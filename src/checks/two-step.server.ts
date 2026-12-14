/**
 * Data of the two-step match (two-step.ts). The invoice and its contract are passed in (already loaded by the
 * reconciliation); everything else about the invoice's delivery is ONE query (one subrequest, whatever the
 * number of lots or invoices): the delivery with its declared figures (`declaredSelect`, the same fragment as
 * every delivery read), its call-off, the other invoices of the delivery with their weights and contained
 * metal, and the delivery's lots with their final (FA, active stage) analysis. No delivery: no query.
 */
import type { ContractDetail } from '../contracts/contracts.js';
import {
  declaredSelect,
  withDeclared,
  type DeclaredColumns,
} from '../deliveries/declared.server.js';
import type { CallOff } from '../deliveries/deliveries.js';
import type { Invoice, InvoiceKind, PrintedContainedMetal } from '../invoices/invoices.js';
import type { AnalysisLine } from '../quality/analysis.js';
import type { Tenant } from '../tenancy/tenant.js';
import type { Unit } from '../units/units.js';
import {
  twoStepMatch,
  type TwoStepInput,
  type TwoStepInvoice,
  type TwoStepMatch,
} from './two-step.js';

const num = (column: string) => `trim_scale(${column})::text`;

type Json<T> = T | string;
const parsed = <T>(value: Json<T> | null | undefined, empty: T): T =>
  value === null || value === undefined
    ? empty
    : typeof value === 'string'
      ? (JSON.parse(value) as T)
      : value;

interface OtherInvoiceJson {
  id: string;
  number: string;
  externalNumber: string | null;
  kind: InvoiceKind;
  invoiceDate: string;
  nwwKg: string;
  ndwKg: string;
  printed: boolean;
  moisturePct: string | null;
  containedMetals: PrintedContainedMetal[] | null;
  lines: { element: string; containedKg: string }[] | null;
}

interface LotJson {
  id: string;
  nwwKg: string;
  ndwKg: string;
  elements: { element: string; percentage: string; kg: string }[] | null;
  fa: AnalysisLine[] | null;
}

interface DeliveryRow extends DeclaredColumns {
  number: string;
  callOff: Json<
    Pick<
      CallOff,
      'itemId' | 'number' | 'quantity' | 'unit' | 'quantityBasis' | 'quantityBasisElement'
    >
  >;
  otherInvoices: Json<OtherInvoiceJson[]> | null;
  lots: Json<LotJson[]> | null;
}

const deliveryQuery = `SELECT d.number, ${declaredSelect},
    json_build_object('itemId', o.item_id, 'number', o.number, 'quantity', ${num('o.quantity')},
      'unit', o.unit, 'quantityBasis', o.quantity_basis, 'quantityBasisElement', o.quantity_basis_element
    ) AS "callOff",
    (SELECT json_agg(json_build_object('id', i.id, 'number', i.number, 'externalNumber', i.external_number,
        'kind', i.kind, 'invoiceDate', i.invoice_date, 'nwwKg', ${num('i.nww_kg')},
        'ndwKg', ${num('i.ndw_kg')}, 'printed', i.figures_source = 'printed',
        'moisturePct', i.printed_moisture_pct::text,
        'containedMetals', (SELECT json_agg(json_build_object('element', m.element,
            'gradePct', m.grade_pct::text, 'quantity', m.quantity::text, 'unit', m.unit) ORDER BY m.sort_order)
          FROM invoice_contained_metals m WHERE m.organisation_id = i.organisation_id AND m.invoice_id = i.id),
        'lines', (SELECT json_agg(json_build_object('element', l.element,
            'containedKg', ${num('l.contained_kg')}) ORDER BY l.sort_order)
          FROM invoice_lines l WHERE l.organisation_id = i.organisation_id AND l.invoice_id = i.id))
        ORDER BY i.number)
       FROM invoices i
      WHERE i.organisation_id = d.organisation_id AND i.delivery_id = d.id AND i.id <> $3) AS "otherInvoices",
    (SELECT json_agg(json_build_object('id', lt.id, 'nwwKg', ${num('lt.nww_kg')}, 'ndwKg', ${num('lt.ndw_kg')},
        'elements', (SELECT json_agg(json_build_object('element', e.element,
            'percentage', ${num('e.percentage')}, 'kg', ${num('e.kg')}) ORDER BY e.sort_order)
          FROM lot_elements e WHERE e.organisation_id = lt.organisation_id AND e.lot_id = lt.id),
        'fa', (SELECT json_agg(json_build_object('element', ae.element,
            'percentage', ${num('ae.percentage')}, 'basis', ae.basis) ORDER BY ae.sort_order)
          FROM analyses a JOIN quality_stages s ON s.id = a.stage_id AND s.organisation_id = a.organisation_id
          JOIN analysis_elements ae ON ae.analysis_id = a.id AND ae.organisation_id = a.organisation_id
          WHERE a.organisation_id = lt.organisation_id AND a.lot_id = lt.id
            AND s.code = 'FA' AND s.status = 'active')) ORDER BY lt.number)
       FROM lots lt WHERE lt.organisation_id = d.organisation_id AND lt.delivery_id = d.id) AS lots
  FROM deliveries d JOIN call_offs o ON o.id = d.call_off_id AND o.organisation_id = d.organisation_id
 WHERE d.organisation_id = $1 AND d.id = $2`;

const toInvoice = (o: OtherInvoiceJson): TwoStepInvoice => ({
  id: o.id,
  number: o.number,
  externalNumber: o.externalNumber,
  kind: o.kind,
  invoiceDate: o.invoiceDate,
  nwwKg: o.nwwKg,
  ndwKg: o.ndwKg,
  printed: o.printed
    ? { moisturePct: o.moisturePct, containedMetals: o.containedMetals ?? [] }
    : null,
  lines: o.lines ?? [],
});

/** The two-step match of an invoice of this organisation (its contract given). */
export async function getTwoStepMatch(
  tenant: Tenant,
  invoice: Invoice,
  contract: ContractDetail,
  tolerancePct: number
): Promise<TwoStepMatch> {
  const row = invoice.deliveryId
    ? await tenant.db.first<DeliveryRow>(deliveryQuery, [
        tenant.organisationId,
        invoice.deliveryId,
        invoice.id,
      ])
    : null;
  const delivery = row ? withDeclared(row) : null;
  const callOff = row ? parsed(row.callOff, null) : null;
  const item = callOff
    ? (contract.items.find((i) => i.id === callOff.itemId) ?? null)
    : contract.items.length === 1
      ? (contract.items[0] ?? null)
      : null;
  const lots: TwoStepInput['lots'] = [];
  const finalAnalyses: TwoStepInput['finalAnalyses'] = [];
  for (const lot of parsed<LotJson[]>(row?.lots, [])) {
    lots.push({ id: lot.id, nwwKg: lot.nwwKg, ndwKg: lot.ndwKg, elements: lot.elements ?? [] });
    if (lot.fa) finalAnalyses.push({ lotId: lot.id, elements: lot.fa });
  }

  // Element units follow the metal's price reference as the declared figures give them (Ni mt, Co lb).
  const elementUnits: Record<string, Unit> = {};
  for (const a of delivery?.declared.assays ?? []) elementUnits[a.element] = a.unit;

  return twoStepMatch({
    invoice,
    contractNumber: contract.number,
    item,
    callOff,
    delivery: delivery ? { number: delivery.number, declared: delivery.declared } : null,
    lots,
    finalAnalyses,
    otherInvoices: parsed<OtherInvoiceJson[]>(row?.otherInvoices, []).map(toInvoice),
    tolerancePct,
    elementUnits,
  });
}
