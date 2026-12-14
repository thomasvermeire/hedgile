import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { FieldInputError } from '../contracts/input-error.js';
import {
  chargeAmount as calcCharge,
  chargeBasisText,
  chargeDirectionLabels,
  chargeQuantityName,
} from '../contracts/charges.js';
import { getContract } from '../contracts/contracts.server.js';
import type { Direction } from '../contracts/contracts.js';
import { otherConditionsDeducted } from '../contracts/other-conditions.js';
import {
  getContractTotals,
  getDelivery,
  getDeliveryTotals,
} from '../deliveries/deliveries.server.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import { snapshotAfter } from '../snapshots/snapshots.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import {
  add,
  amount,
  div,
  mul,
  roundQuantity,
  roundValue,
  sub,
  toDecimalString,
  type Amount,
} from '../units/decimal.js';
import { convert } from '../units/units.js';
import {
  invoiceInput,
  type Invoice,
  type InvoiceCharge,
  type InvoiceLine,
  type InvoiceSummary,
  type PrintedInvoice,
} from './invoices.js';

/** The contract or delivery of an invoice is not this organisation's, or the figures cannot be derived. */
export class InvoiceInputError extends FieldInputError {
  constructor(field: string, message: string) {
    super(field, message);
    this.name = 'InvoiceInputError';
  }
}

const num = (column: string, alias: string) => `trim_scale(${column})::text AS "${alias}"`;

const summarySelect = `i.id, i.contract_id AS "contractId", c.number AS "contractNumber", c.direction,
  i.delivery_id AS "deliveryId", d.number AS "deliveryNumber", i.number,
  i.external_number AS "externalNumber", i.settles_invoice_id AS "settlesInvoiceId", i.kind, i.invoice_date AS "invoiceDate", i.currency,
  ${num('i.total', 'total')}, ${num('i.amount_due', 'amountDue')}, i.system_date AS "systemDate",
  i.posting_date AS "postingDate"`;
const summaryFrom = `invoices i JOIN contracts c ON c.id = i.contract_id LEFT JOIN deliveries d ON d.id = i.delivery_id`;

/**
 * The printed figures of an invoice (alias `inv`) as one JSON value, read in the detail query (no extra
 * subrequest). Decimals are text with their stored scale (as printed); null when the figures were computed.
 */
const printedSelect = `CASE WHEN inv.figures_source = 'printed' THEN json_build_object(
    'pricingMonth', inv.pricing_month, 'seller', inv.seller, 'billTo', inv.bill_to,
    'attention', inv.attention, 'material', inv.material_text, 'countryOfOrigin', inv.origin_text,
    'incoterm', inv.incoterm_text, 'contractReference', inv.contract_reference,
    'contractReferenceLabel', inv.contract_reference_label, 'paymentReference', inv.payment_reference,
    'totalWmt', inv.printed_total_wmt::text, 'moisturePct', inv.printed_moisture_pct::text,
    'dmt', inv.printed_dmt::text,
    'weightLines', COALESCE((SELECT json_agg(json_build_object('containerType', w.container_type,
        'unit', w.unit, 'wetWeight', w.wet_weight::text) ORDER BY w.sort_order)
      FROM invoice_weight_lines w WHERE w.organisation_id = inv.organisation_id AND w.invoice_id = inv.id), '[]'::json),
    'containedMetals', COALESCE((SELECT json_agg(json_build_object('element', m.element,
        'gradePct', m.grade_pct::text, 'quantity', m.quantity::text, 'unit', m.unit) ORDER BY m.sort_order)
      FROM invoice_contained_metals m WHERE m.organisation_id = inv.organisation_id AND m.invoice_id = inv.id), '[]'::json),
    'priceLines', COALESCE((SELECT json_agg(json_build_object('metal', p.metal, 'priceUnit', p.price_unit,
        'unitPrice', p.unit_price::text, 'payablePct', p.payable_pct::text,
        'payableAmount', p.payable_amount::text) ORDER BY p.sort_order)
      FROM invoice_price_lines p WHERE p.organisation_id = inv.organisation_id AND p.invoice_id = inv.id), '[]'::json),
    'charges', COALESCE((SELECT json_agg(json_build_object('code', c.code, 'name', c.name,
        'unitBasis', c.unit_basis, 'rate', c.rate::text, 'amount', c.amount::text, 'onFinal', c.on_final)
        ORDER BY c.sort_order)
      FROM invoice_printed_charges c WHERE c.organisation_id = inv.organisation_id AND c.invoice_id = inv.id), '[]'::json)
  ) END AS printed`;

interface DetailRow {
  id: string;
  dueDate: string | null;
  dueDateSource: Invoice['dueDateSource'];
  printed: PrintedInvoice | string | null;
  nwwKg: string;
  ndwKg: string;
  fixedCosts: string;
  freightReimbursement: string;
  metalsTotal: string;
  chargesTotal: string;
  otherConditionsTotal: string;
  invoicedPct: string;
  provisionalPaid: string;
}

async function withDetail(tenant: Tenant, summaries: InvoiceSummary[]): Promise<Invoice[]> {
  if (summaries.length === 0) return [];
  const ids = summaries.map((s) => s.id);
  const details = await tenant.db.query<DetailRow>(
    `SELECT id, ${num('nww_kg', 'nwwKg')}, ${num('ndw_kg', 'ndwKg')}, ${num('fixed_costs', 'fixedCosts')},
            ${num('freight_reimbursement', 'freightReimbursement')}, ${num('metals_total', 'metalsTotal')},
            ${num('charges_total', 'chargesTotal')}, ${num('other_conditions_total', 'otherConditionsTotal')},
            ${num('invoiced_pct', 'invoicedPct')},
            ${num('provisional_paid', 'provisionalPaid')}, due_date AS "dueDate",
            due_date_source AS "dueDateSource", ${printedSelect}
       FROM invoices inv WHERE organisation_id = $1 AND id = ANY($2::text[])`,
    [tenant.organisationId, ids]
  );
  const lines = await tenant.db.query<InvoiceLine & { invoiceId: string }>(
    `SELECT invoice_id AS "invoiceId", element, ${num('assay_pct', 'assayPct')},
            ${num('contained_kg', 'containedKg')}, ${num('payable_pct', 'payablePct')},
            ${num('payable_kg', 'payableKg')}, ${num('metal_price', 'metalPrice')}, ${num('amount', 'amount')}
       FROM invoice_lines WHERE organisation_id = $1 AND invoice_id = ANY($2::text[])
      ORDER BY invoice_id, sort_order`,
    [tenant.organisationId, ids]
  );
  const charges = await tenant.db.query<InvoiceCharge & { invoiceId: string }>(
    `SELECT invoice_id AS "invoiceId", code, ${num('amount_per_wmt', 'amountPerWmt')},
            unit_basis AS "unitBasis", direction, element, ${num('amount', 'amount')}
       FROM invoice_charges WHERE organisation_id = $1 AND invoice_id = ANY($2::text[])
      ORDER BY invoice_id, sort_order`,
    [tenant.organisationId, ids]
  );
  const strip = <T extends { invoiceId: string }>({ invoiceId: _invoiceId, ...rest }: T) => rest;
  return summaries.map((summary) => {
    const detail = details.find((d) => d.id === summary.id);
    const { id: _id, printed, ...rest } = detail ?? ({} as DetailRow);
    return {
      ...summary,
      ...rest,
      printed:
        typeof printed === 'string' ? (JSON.parse(printed) as PrintedInvoice) : (printed ?? null),
      lines: lines.filter((l) => l.invoiceId === summary.id).map(strip),
      charges: charges.filter((c) => c.invoiceId === summary.id).map(strip),
    } as Invoice;
  });
}

interface Filter {
  contractId?: string;
  deliveryId?: string;
  kind?: string;
  direction?: Direction;
}

/** Invoices (summaries), narrowed to a contract, delivery, kind or direction. */
export async function listInvoices(tenant: Tenant, filter: Filter = {}): Promise<InvoiceSummary[]> {
  return tenant.db.query<InvoiceSummary>(
    `SELECT ${summarySelect} FROM ${summaryFrom}
      WHERE i.organisation_id = $1 AND ($2::text IS NULL OR i.contract_id = $2)
        AND ($3::text IS NULL OR i.delivery_id = $3) AND ($4::text IS NULL OR i.kind = $4)
        AND ($5::text IS NULL OR c.direction = $5)
      ORDER BY c.number, i.number`,
    [
      tenant.organisationId,
      filter.contractId ?? null,
      filter.deliveryId ?? null,
      filter.kind ?? null,
      filter.direction ?? null,
    ]
  );
}

/**
 * Every invoice of a contract with its weights, metal lines, charges and totals: what the contract
 * overview shows, whether or not the Invoices menu entry is unlocked. Empty for another organisation.
 */
export async function listContractInvoices(tenant: Tenant, contractId: string): Promise<Invoice[]> {
  return withDetail(tenant, await listInvoices(tenant, { contractId }));
}

export async function getInvoice(tenant: Tenant, id: string): Promise<Invoice | null> {
  const summary = await tenant.db.first<InvoiceSummary>(
    `SELECT ${summarySelect} FROM ${summaryFrom} WHERE i.organisation_id = $1 AND i.id = $2`,
    [tenant.organisationId, id]
  );
  return summary ? ((await withDetail(tenant, [summary]))[0] ?? null) : null;
}

const exact = (a: Amount, places: number): string => {
  const text = toDecimalString(a, places);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
};
const HUNDRED = amount('100');
const THOUSAND = amount('1000');

/**
 * Create an invoice against a contract (and a delivery). The server works out every figure from the
 * weights, assays, payable % and metal prices, rounding each money figure once (2 decimals) and each
 * weight once (5 decimals); a final invoice settles the provisional invoices of the same delivery
 * (or contract). Provenance of the totals and each metal line is recorded in the same batch.
 */
export async function createInvoice(
  tenant: Tenant,
  rawInput: unknown,
  postingDate: string
): Promise<string> {
  const input = invoiceInput.parse(rawInput);
  const contract = await getContract(tenant, input.contractId);
  if (!contract) throw new InvoiceInputError('contractId', 'Choose one of your contracts');
  if (input.deliveryId) {
    const delivery = await getDelivery(tenant, input.deliveryId);
    if (!delivery || delivery.contractId !== contract.id) {
      throw new InvoiceInputError('deliveryId', 'Choose a delivery of this contract');
    }
  }

  // The provisional invoice a final invoice settles: one invoice of this contract, not settled yet.
  let settles: { id: string; label: string; amountDue: string; deliveryId: string | null } | null =
    null;
  if (input.settlesInvoiceId) {
    const row = await tenant.db.first<{
      id: string;
      number: string;
      externalNumber: string | null;
      kind: string;
      contractId: string;
      deliveryId: string | null;
      amountDue: string;
      settledBy: string | null;
    }>(
      `SELECT i.id, i.number, i.external_number AS "externalNumber", i.kind, i.contract_id AS "contractId",
              i.delivery_id AS "deliveryId", trim_scale(i.amount_due)::text AS "amountDue",
              (SELECT f.number FROM invoices f WHERE f.organisation_id = i.organisation_id
                  AND f.settles_invoice_id = i.id LIMIT 1) AS "settledBy"
         FROM invoices i WHERE i.organisation_id = $1 AND i.id = $2`,
      [tenant.organisationId, input.settlesInvoiceId]
    );
    const field = 'settlesInvoiceId';
    if (!row || row.contractId !== contract.id) {
      throw new InvoiceInputError(field, 'Choose a provisional invoice of this contract');
    }
    if (row.kind !== 'provisional') {
      throw new InvoiceInputError(field, 'A final invoice settles a provisional invoice');
    }
    if (row.settledBy) {
      throw new InvoiceInputError(
        field,
        `${row.externalNumber ?? row.number} is already settled by ${row.settledBy}`
      );
    }
    if (input.deliveryId && row.deliveryId && input.deliveryId !== row.deliveryId) {
      throw new InvoiceInputError(field, 'That provisional invoice is on another delivery');
    }
    settles = {
      id: row.id,
      label: row.externalNumber ?? row.number,
      amountDue: row.amountDue,
      deliveryId: row.deliveryId,
    };
  }
  const deliveryId = input.deliveryId ?? settles?.deliveryId ?? null;

  // Weights: as entered, else what the lots of the delivery (or contract) add up to.
  let nww: Amount;
  let ndw: Amount;
  if (input.nww !== undefined && input.ndw !== undefined) {
    nww = convert(amount(input.nww), input.unit, 'kg');
    ndw = convert(amount(input.ndw), input.unit, 'kg');
  } else {
    const totals = deliveryId
      ? await getDeliveryTotals(tenant, deliveryId)
      : await getContractTotals(tenant, contract.id);
    if (totals.lots === 0) {
      throw new InvoiceInputError('nww', 'Enter the weights: there are no lots to take them from');
    }
    nww = amount(totals.nwwKg);
    ndw = amount(totals.ndwKg);
  }
  if (roundQuantityValue(ndw) > roundQuantityValue(nww)) {
    throw new InvoiceInputError('ndw', 'The dry weight cannot exceed the wet weight');
  }
  const nwwKg = exact(roundQuantity(nww), 5);
  const ndwKg = exact(roundQuantity(ndw), 5);

  const id = newId('inv');
  const currency = input.currency ?? contract.currency;
  const statements: Statement[] = [];

  // Metal lines
  let metalsTotal = amount('0');
  const payableByElement = new Map<string, Amount>();
  const lines = input.lines.map((line, n) => {
    const contained = div(mul(ndw, amount(line.assayPct)), HUNDRED);
    const payable = div(mul(contained, amount(line.payablePct)), HUNDRED);
    const value = roundValue(mul(div(payable, THOUSAND), amount(line.metalPrice)));
    metalsTotal = add(metalsTotal, value);
    payableByElement.set(line.element, payable);
    return {
      line,
      n,
      containedKg: exact(roundQuantity(contained), 5),
      payableKg: exact(roundQuantity(payable), 5),
      amount: exact(value, 2),
    };
  });

  // Charges: the contract's unless given, each by its own unit basis (see contracts/charges.ts)
  const chargeInputs = (
    input.charges ??
    contract.charges.map((c) => ({
      code: c.code,
      amountPerWmt: c.amountPerWmt,
      unitBasis: c.unitBasis,
      direction: c.direction,
      element: c.element,
    }))
  ).map((c) => {
    const onContract = contract.charges.find((x) => x.code === c.code);
    const unitBasis = c.unitBasis ?? onContract?.unitBasis ?? 'wmt';
    const direction = c.direction ?? onContract?.direction ?? 'deduct';
    const element = unitBasis === 'payable_lb' ? (c.element ?? onContract?.element ?? null) : null;
    return { code: c.code, amountPerWmt: c.amountPerWmt, unitBasis, direction, element };
  });
  let chargesTotal = amount('0');
  const charges = chargeInputs.map((charge, n) => {
    const raw = calcCharge(charge, {
      nwwKg: nww,
      ndwKg: ndw,
      payableKg: (element) => payableByElement.get(element) ?? null,
    });
    if (raw === null) {
      throw new InvoiceInputError(
        'charges',
        `Charge ${charge.code} is per lb payable ${charge.element ?? ''}: add a ${charge.element ?? 'metal'} line to the invoice`
      );
    }
    // raw is the amount deducted (negative for an added charge); the total nets them, each charge
    // keeps its positive size and its direction
    const value = roundValue(raw);
    chargesTotal = add(chargesTotal, value);
    const size = charge.direction === 'add' ? sub(amount('0'), value) : value;
    return { charge, n, amount: exact(size, 2) };
  });

  const fixedCosts = amount(input.fixedCosts ?? contract.fixedCosts ?? '0');
  const freight = amount(input.freightReimbursement ?? contract.freightReimbursement ?? '0');
  // Other pricing conditions: the contract's lump sums, applied like fixed costs (net deducted).
  const otherConditions = contract.otherConditions ?? [];
  const otherTotal = roundValue(otherConditionsDeducted(otherConditions));
  const total = roundValue(
    add(sub(sub(sub(metalsTotal, chargesTotal), fixedCosts), otherTotal), freight)
  );

  const invoicedPct =
    input.kind === 'final' ? '100' : (input.invoicedPct ?? contract.provisionalPct);
  let provisionalPaid = amount('0');
  let due: Amount;
  if (input.kind === 'final' && settles) {
    provisionalPaid = amount(settles.amountDue);
    due = roundValue(sub(total, provisionalPaid));
  } else if (input.kind === 'final') {
    const paid = await tenant.db.first<{ paid: string }>(
      `SELECT COALESCE(SUM(amount_due), 0)::text AS paid FROM invoices
        WHERE organisation_id = $1 AND contract_id = $2 AND kind = 'provisional'
          AND delivery_id IS NOT DISTINCT FROM $3`,
      [tenant.organisationId, contract.id, deliveryId]
    );
    provisionalPaid = amount(paid?.paid ?? '0');
    due = roundValue(sub(total, provisionalPaid));
  } else {
    due = roundValue(div(mul(total, amount(invoicedPct)), HUNDRED));
  }

  const prefix = contract.direction === 'purchase' ? 'PI' : 'SI';
  statements.push(
    sql(
      `INSERT INTO invoices (id, organisation_id, contract_id, delivery_id, number, external_number, kind,
                             invoice_date, currency, nww_kg, ndw_kg, fixed_costs, freight_reimbursement,
                             metals_total, charges_total, total, invoiced_pct, provisional_paid, amount_due,
                             posting_date, created_by, settles_invoice_id, other_conditions_total)
       SELECT $1, $2, $3, $4, $5 || lpad((COALESCE(MAX(substr(i.number, 3)::int), 0) + 1)::text, 6, '0'),
              $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $23, $24
         FROM invoices i JOIN contracts c ON c.id = i.contract_id
        WHERE i.organisation_id = $2 AND c.direction = $22`,
      id,
      tenant.organisationId,
      contract.id,
      deliveryId,
      prefix,
      input.externalNumber,
      input.kind,
      input.invoiceDate,
      currency,
      nwwKg,
      ndwKg,
      exact(fixedCosts, 5),
      exact(freight, 5),
      exact(metalsTotal, 2),
      exact(chargesTotal, 2),
      exact(total, 2),
      invoicedPct,
      exact(provisionalPaid, 2),
      exact(due, 2),
      postingDate,
      tenant.userId,
      contract.direction,
      settles?.id ?? null,
      exact(otherTotal, 2)
    )
  );
  for (const { line, n, containedKg, payableKg, amount: lineAmount } of lines) {
    statements.push(
      sql(
        `INSERT INTO invoice_lines (id, organisation_id, invoice_id, element, assay_pct, contained_kg,
                                    payable_pct, payable_kg, metal_price, amount, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        newId('ivl'),
        tenant.organisationId,
        id,
        line.element,
        line.assayPct,
        containedKg,
        line.payablePct,
        payableKg,
        line.metalPrice,
        lineAmount,
        n
      ),
      provenanceStatement(tenant, {
        objectType: 'invoice',
        objectId: id,
        field: `amount:${line.element}`,
        value: lineAmount,
        trigger: 'market',
        mode: 'automatic',
        formula: 'NDW × assay % × payable % × metal price / 1000',
        inputs: [
          { name: 'NDW', value: ndwKg, source: 'kg' },
          { name: 'assay %', value: line.assayPct },
          { name: 'payable %', value: line.payablePct },
          { name: 'metal price', value: line.metalPrice, source: `${currency} per mt` },
        ],
      })
    );
  }
  for (const { charge, n, amount: chargeValue } of charges) {
    statements.push(
      sql(
        `INSERT INTO invoice_charges (id, organisation_id, invoice_id, code, amount_per_wmt, amount, sort_order,
                                      unit_basis, element, direction)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        newId('ivc'),
        tenant.organisationId,
        id,
        charge.code,
        charge.amountPerWmt,
        chargeValue,
        n,
        charge.unitBasis,
        charge.element,
        charge.direction
      ),
      provenanceStatement(tenant, {
        objectType: 'invoice',
        objectId: id,
        field: `charge:${charge.code}`,
        value: chargeValue,
        trigger: 'pricing_conditions',
        mode: 'automatic',
        formula: `${chargeQuantityName(charge)} × unit cost, ${charge.direction === 'add' ? 'added to' : 'deducted from'} the invoice`,
        inputs: [
          {
            name: 'unit cost',
            value: charge.amountPerWmt,
            source: `${currency} ${chargeBasisText(charge)}`,
          },
          { name: 'basis', value: chargeBasisText(charge) },
          { name: 'direction', value: chargeDirectionLabels[charge.direction] },
        ],
      })
    );
  }
  const fromLots = input.nww === undefined;
  for (const [field, value, label] of [
    ['nwwKg', nwwKg, 'NWW'],
    ['ndwKg', ndwKg, 'NDW'],
  ] as const) {
    statements.push(
      provenanceStatement(
        tenant,
        fromLots
          ? {
              objectType: 'invoice',
              objectId: id,
              field,
              value,
              trigger: 'quantity',
              mode: 'automatic',
              formula: `${label} of the lots`,
              inputs: [{ name: `${label} of the lots`, value, source: 'kg' }],
            }
          : { objectType: 'invoice', objectId: id, field, value, trigger: 'manual', mode: 'manual' }
      )
    );
  }
  statements.push(
    provenanceStatement(tenant, {
      objectType: 'invoice',
      objectId: id,
      field: 'total',
      value: exact(total, 2),
      trigger: 'pricing_conditions',
      mode: 'automatic',
      formula:
        otherConditions.length > 0
          ? 'metals − charges − fixed costs − other pricing conditions (net deducted) + freight reimbursement'
          : 'metals − charges − fixed costs + freight reimbursement',
      inputs: [
        { name: 'metals', value: exact(metalsTotal, 2) },
        { name: 'charges', value: exact(chargesTotal, 2) },
        { name: 'fixed costs', value: exact(fixedCosts, 2) },
        ...(otherConditions.length > 0
          ? [
              {
                name: 'other pricing conditions',
                value: exact(otherTotal, 2),
                source: otherConditions
                  .map((o) => `${o.description} ${o.direction === 'add' ? '+' : '−'}${o.amount}`)
                  .join(', ')
                  .slice(0, 200),
              },
            ]
          : []),
        { name: 'freight reimbursement', value: exact(freight, 2) },
      ],
    }),
    provenanceStatement(
      tenant,
      input.kind === 'final'
        ? {
            objectType: 'invoice',
            objectId: id,
            field: 'amountDue',
            value: exact(due, 2),
            trigger: 'pricing_conditions',
            mode: 'automatic',
            formula: 'total − provisional invoices paid',
            inputs: [
              { name: 'total', value: exact(total, 2) },
              {
                name: settles
                  ? `provisional invoice paid (${settles.label})`
                  : 'provisional invoices paid',
                value: exact(provisionalPaid, 2),
              },
            ],
          }
        : {
            objectType: 'invoice',
            objectId: id,
            field: 'amountDue',
            value: exact(due, 2),
            trigger: 'pricing_conditions',
            mode: 'automatic',
            formula: 'total × invoiced % / 100',
            inputs: [
              { name: 'total', value: exact(total, 2) },
              { name: 'invoiced %', value: invoicedPct, source: 'contract provisional %' },
            ],
          }
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'invoice.created',
      objectType: 'invoice',
      objectId: id,
      details: {
        contractId: contract.id,
        kind: input.kind,
        ...(settles ? { settlesInvoiceId: settles.id } : {}),
      },
    })
  );
  await tenant.db.batch(statements);
  await snapshotAfter(tenant, contract.id, {
    event: input.kind === 'final' ? 'final_invoice' : 'provisional_invoice',
    objectType: 'invoice',
    objectId: id,
    eventDate: postingDate,
  });
  return id;
}

function roundQuantityValue(a: Amount): number {
  return Number(toDecimalString(roundQuantity(a), 5));
}
