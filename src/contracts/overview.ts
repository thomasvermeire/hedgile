/** The contract overview as the browser needs it (data access: overview.server.ts). */
import { otherConditionField } from './other-conditions';
import { penaltyField } from './penalties';
import type { ContractPenalties } from './penalty-engine';
import type { CallOff, Delivery, Lot, Totals } from '../deliveries/deliveries.js';
import type { Invoice } from '../invoices/invoices.js';
import type { ActiveQuality, Analysis, Certificate, InspectionLot } from '../quality/analysis.js';
import type { MetalPricingLine } from '../hedging/lines.js';
import type { HedgingLineRow } from '../hedging/views.js';
import type { ContractChange } from './changes.js';
import type { ContractDetail, PricingLine } from './contracts.js';
import type { DocumentInfo } from './documents.js';

/**
 * The tabs only a saved contract has, in order. There is no Overview tab any more: its dates and
 * provenance are the "Dates and provenance" card at the end of the Header tab.
 */
export const overviewTabs = [
  { id: 'deliveries', label: 'Deliveries and lots' },
  { id: 'quality', label: 'Quality' },
  { id: 'invoices', label: 'Invoices' },
  { id: 'pricing', label: 'Pricing lines' },
  { id: 'hedging', label: 'Hedging lines' },
  { id: 'waterfall', label: 'Waterfall' },
  { id: 'documents', label: 'Documents' },
] as const;
export type OverviewTabId = (typeof overviewTabs)[number]['id'];

export interface ContractOverview {
  contract: ContractDetail;
  /** What all lots of the contract add up to. */
  totals: Totals;
  callOffs: CallOff[];
  deliveries: Delivery[];
  deliveryTotals: { deliveryId: string; totals: Totals }[];
  lots: Lot[];
  inspectionLots: InspectionLot[];
  analyses: Analysis[];
  certificates: Certificate[];
  activeQuality: { lotId: string; quality: ActiveQuality }[];
  /** Invoices in full, read from the contract (the Invoices menu entries are locked). */
  invoices: Invoice[];
  pricingLines: PricingLine[];
  /** The pricing lines as the hedging engine completes them (QP dates, contained metal, price). */
  metalPricingLines: MetalPricingLine[];
  /** Decimals of the prices on the Pricing lines screen (display only; default 5). */
  priceDecimals?: number;
  /** Decimals of the kg quantities on the Pricing and Hedging lines tabs (display only; default 3). */
  quantityDecimals?: number;
  /** The contract's hedging lines: originals, reversals and replacements. */
  hedgingLines: HedgingLineRow[];
  /** The contract's change history: QP and hedging line changes caused by event dates, newest first. */
  changes: ContractChange[];
  /** Documents on the contract and on its deliveries, analyses and invoices. */
  documents: DocumentInfo[];
  /**
   * Impurity penalties per lot (and per delivery without lots), provisional and final side by side
   * (`penalty-engine.ts`); null when the contract has no penalty schedule. Optional for older fixtures.
   */
  penalties?: ContractPenalties | null;
}

/** One figure on the overview and where its provenance is recorded. */
export interface Figure {
  objectType: string;
  objectId: string;
  field: string;
}

function totalsFigures(objectType: string, objectId: string, totals: Totals): Figure[] {
  if (totals.lots === 0) return [];
  return [
    { objectType, objectId, field: 'nwwKg' },
    { objectType, objectId, field: 'ndwKg' },
    ...totals.elements.map((e) => ({ objectType, objectId, field: `kg:${e.element}` })),
  ];
}

/**
 * Every figure the overview shows, each with the provenance record that explains it. The page
 * renders exactly these as ProvenanceValue, and a test checks each has a record.
 */
export function overviewFigures(o: ContractOverview): Figure[] {
  const c = o.contract;
  const figures: Figure[] = [];
  const on = (objectType: string, objectId: string, ...fields: string[]) =>
    fields.forEach((field) => figures.push({ objectType, objectId, field }));
  on('contract', c.id, 'provisionalPct', 'spotExchangeRate');
  if (c.fixedCosts) on('contract', c.id, 'fixedCosts');
  if (c.freightReimbursement) on('contract', c.id, 'freightReimbursement');
  on('contract', c.id, ...c.charges.map((x) => `charge:${x.code}`));
  on('contract', c.id, ...(c.otherConditions ?? []).map((x) => otherConditionField(x.lineNo)));
  on('contract', c.id, ...(c.penalties ?? []).map((x) => penaltyField(x.lineNo)));
  on('contract', c.id, ...c.containerLimits.map((x) => `limit:${x.containerType}`));
  for (const item of c.items) on('contract_item', item.id, 'quantity', 'tolerancePct');
  for (const callOff of o.callOffs) on('call_off', callOff.id, 'quantity');
  figures.push(...totalsFigures('contract', c.id, o.totals));
  for (const { deliveryId, totals } of o.deliveryTotals) {
    figures.push(...totalsFigures('delivery', deliveryId, totals));
  }
  for (const lot of o.lots) {
    on(
      'lot',
      lot.id,
      'nwwKg',
      'h2oPct',
      'ndwKg',
      ...lot.elements.flatMap((e) => [`pct:${e.element}`, `kg:${e.element}`])
    );
  }
  for (const a of o.analyses) on('analysis', a.id, ...a.elements.map((e) => `pct:${e.element}`));
  for (const inv of o.invoices) {
    on('invoice', inv.id, 'nwwKg', 'ndwKg', ...inv.lines.map((l) => `amount:${l.element}`));
    on('invoice', inv.id, 'total', 'amountDue');
    // A provisional invoice confirmed from its draft: its printed lines and due date.
    if (inv.printed) {
      on('invoice', inv.id, ...inv.printed.priceLines.map((l) => `amount:${l.metal}`));
      on(
        'invoice',
        inv.id,
        ...inv.printed.charges.filter((c) => c.amount !== null).map((c) => `charge:${c.code}`)
      );
      if (inv.dueDate) on('invoice', inv.id, 'dueDate');
    }
  }
  for (const line of o.metalPricingLines) {
    if (line.quantityKg !== null) on('pricing_line', line.id, 'quantityKg');
    // A provisional line's price is read from its own QP, not stored: no provenance to show.
    if (line.price !== null && line.kind === 'final') on('pricing_line', line.id, 'price');
  }
  for (const line of o.hedgingLines) {
    on('metal_hedging_line', line.id, 'quantity');
    if (line.price !== null && !line.isReversal) on('metal_hedging_line', line.id, 'price');
  }
  return figures;
}
