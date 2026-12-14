/**
 * Two-step match (improvement 6b1d7e9b): the quantity of an invoice followed down the chain contract ->
 * call-off -> delivery -> invoice, every step converted to the contract's quantity basis (contained
 * element, WMT or DMT).
 *   - A PROVISIONAL invoice is matched against the delivery's DECLARED figures (WMT, H2O %, DMT, contained
 *     metal), less what other provisional invoices of the same delivery already invoice.
 *   - A FINAL invoice is matched against the delivery's LOTS (Σ outturn weights) and the final analysis
 *     (FA, NDW-weighted per lot; the lot's own metal content where a lot has no FA). The provisional
 *     payments are deducted in money by the settlement, not here.
 * Each step pair shows the deviation, absolute and in %, for WMT, H2O %, DMT and each contained element,
 * flagged when strictly above the three-way-match tolerance (`exceeds`, same rule). The invoiced quantity
 * is also placed in the contract's tolerance band, and double invoicing is flagged (see `doubleInvoicing`).
 * A step without its figures says so (`missing`) instead of showing zeros.
 *
 * Pure and browser-safe: exact decimals, rounded once when shown (5 decimals). Data: two-step.server.ts.
 */
import type { ContractItem, QuantityBasis, QualityLine } from '../contracts/contracts.js';
import type { CallOff, Delivery, Lot } from '../deliveries/deliveries.js';
import { DECLARED_SOURCE_LABELS } from '../deliveries/declared.js';
import type { Invoice, InvoiceKind, InvoiceLine, PrintedInvoice } from '../invoices/invoices.js';
import { unitOfPrinted } from '../invoices/recalculate.js';
import type { AnalysisLine } from '../quality/analysis.js';
import {
  add,
  amount,
  div,
  equals,
  mul,
  roundTo,
  sub,
  toDecimalString,
  type Amount,
} from '../units/decimal.js';
import { convert, type Unit } from '../units/units.js';
import { compare, deviationText, exceeds, toleranceAmount } from './deviation.js';
import type { MatchStatus } from './three-way.js';

const HUNDRED = amount('100');
const ZERO = amount('0');
const PLACES = 5;

/** WMT, H2O %, DMT or a contained element (`el:Ni`). */
export interface TwoStepMeasure {
  key: string;
  label: string;
  /** mt for weights, % for water, the element's display unit (Ni mt, Co lb) for contained metal. */
  unit: string;
}

export type TwoStepStepKey = 'contract' | 'callOff' | 'delivery' | 'invoice';

/** Figures of one step, per measure key, in the measure's unit (5 decimals); null = not known. */
export type StepValues = Record<string, string | null>;

export interface TwoStepStep {
  key: TwoStepStepKey;
  label: string;
  /** The record's number (contract, call-off, delivery, invoice). */
  reference: string | null;
  /** Where the figures come from, in words. */
  source: string;
  /** Why the step has no figures (no delivery linked, no declared figures, no lots); null when it has. */
  missing: string | null;
  /** A remark that does not stop the step (e.g. a basis that cannot be converted). */
  note: string | null;
  /** The quantity as the record states it ("355 mt contained Ni"); null when not stated. */
  stated: string | null;
  /** The step's quantity on the contract's basis, in the contract item's unit. */
  basisQuantity: string | null;
  values: StepValues;
  /** Measures worked out from the contract item's typical analysis, not stated by the record. */
  derived: string[];
  /** Delivery of a provisional invoice: what other provisional invoices of the delivery already invoice. */
  alreadyInvoiced: StepValues | null;
  /** Delivery of a provisional invoice: `values` less `alreadyInvoiced` (what the pair compares with). */
  net: StepValues | null;
}

export interface TwoStepPairRow {
  key: string;
  /** The measure the contract's quantity basis is stated in. */
  basis: boolean;
  from: string | null;
  to: string | null;
  /** to - from, in the measure's unit (percentage points for H2O). */
  difference: string | null;
  /** (to - from) / |from| x 100, 5 decimals. */
  deviationPct: string | null;
  status: MatchStatus;
}

export interface TwoStepPair {
  from: TwoStepStepKey;
  to: TwoStepStepKey;
  label: string;
  /** Why the pair cannot be compared (one of its steps is missing); null otherwise. */
  missing: string | null;
  rows: TwoStepPairRow[];
  flagged: number;
}

export interface ToleranceBand {
  /** "Ni", "WMT", "DMT". */
  basisLabel: string;
  unit: string;
  contracted: string;
  tolerancePct: string;
  optionHolder: 'buyer' | 'seller' | null;
  min: string;
  max: string;
  /** This invoice's quantity on the contract basis; null when it cannot be worked out. */
  invoiced: string | null;
  /** Invoiced against the contracted quantity, 5 decimals. */
  deviationPct: string | null;
  /** At a limit is within; null when the invoiced quantity is not known. */
  within: boolean | null;
  /** "367.63972 mt Ni, within 284–426 mt (+3.56% vs 355)". */
  text: string;
}

export interface OtherInvoiceOnDelivery {
  id: string;
  number: string;
  externalNumber: string | null;
  kind: InvoiceKind;
  invoiceDate: string;
  /** Its quantity on the contract basis, in the item's unit. */
  basisQuantity: string | null;
  /** Why it looks like the same invoice twice; null when it does not. */
  duplicateOf: string | null;
}

/**
 * Double invoicing of the delivery. Definition (documented in AGENTS.md, "Two-step match"):
 *   provisional invoice: flagged when (a) another provisional invoice of the same delivery is the same
 *     invoice twice (same vendor invoice number, or the same WMT, DMT and quantity on the contract basis),
 *     or (b) the provisional invoices of the delivery together (this one included) invoice strictly more
 *     than the delivery's declared quantity on the contract basis plus the three-way-match tolerance;
 *   final invoice: flagged when the delivery has another final invoice (a delivery is settled once).
 */
export interface DoubleInvoicing {
  /** False when no delivery is linked (nothing to look for). */
  checked: boolean;
  flagged: boolean;
  reasons: string[];
  others: OtherInvoiceOnDelivery[];
  /** Provisional: Σ of this and the other provisional invoices on the contract basis (item unit). */
  invoicedTotal: string | null;
  /** Provisional: the delivery's declared quantity on the contract basis, and that plus the tolerance. */
  declared: string | null;
  limit: string | null;
  text: string;
}

export interface TwoStepMatch {
  kind: InvoiceKind;
  /** What the invoice is matched against: the declared figures (provisional) or the lots (final). */
  source: 'declared' | 'lots';
  sourceText: string;
  basis: { basis: QuantityBasis | null; element: string | null; label: string; unit: string };
  tolerancePct: number;
  measures: TwoStepMeasure[];
  steps: TwoStepStep[];
  pairs: TwoStepPair[];
  band: ToleranceBand | null;
  doubleInvoicing: DoubleInvoicing;
  /** Flagged pair rows, plus one for a quantity outside the band and one for double invoicing. */
  flagged: number;
}

/** What the match reads of an invoice (an `Invoice` is one). */
export interface TwoStepInvoice extends Pick<
  Invoice,
  'id' | 'number' | 'externalNumber' | 'kind' | 'nwwKg' | 'ndwKg' | 'invoiceDate'
> {
  printed?: Pick<PrintedInvoice, 'moisturePct' | 'containedMetals'> | null;
  lines: Pick<InvoiceLine, 'element' | 'containedKg'>[];
}
type InvoiceFigures = TwoStepInvoice;

export interface TwoStepInput {
  invoice: InvoiceFigures;
  contractNumber: string;
  /** The contract item the invoice is for (the call-off's item; the only item without a delivery). */
  item: Pick<
    ContractItem,
    | 'quantity'
    | 'unit'
    | 'tolerancePct'
    | 'toleranceOption'
    | 'quantityBasis'
    | 'quantityBasisElement'
    | 'quality'
  > | null;
  callOff: Pick<
    CallOff,
    'number' | 'quantity' | 'unit' | 'quantityBasis' | 'quantityBasisElement'
  > | null;
  delivery: Pick<Delivery, 'number' | 'declared'> | null;
  /** The delivery's lots (final invoices). */
  lots: Pick<Lot, 'id' | 'nwwKg' | 'ndwKg' | 'elements'>[];
  /** Final (FA) analyses of those lots. */
  finalAnalyses: { lotId: string; elements: AnalysisLine[] }[];
  /** The other invoices of the same delivery (this one may be among them; it is left out). */
  otherInvoices: InvoiceFigures[];
  tolerancePct: number;
  /** Display unit per element; default Co lb, every other element mt (as the three-way match). */
  elementUnits?: Readonly<Record<string, Unit>>;
}

/** Exact figures of a step, in kg (weights and metal) and % (water). */
interface Figures {
  wmt: Amount | null;
  h2o: Amount | null;
  dmt: Amount | null;
  elements: Map<string, Amount>;
}

const NONE: Figures = { wmt: null, h2o: null, dmt: null, elements: new Map() };

const fixed = (a: Amount): string => toDecimalString(roundTo(a, PLACES), PLACES);

/** Plain text with trailing zeros trimmed (the band sentence). */
function trimmed(a: Amount, places = PLACES): string {
  const text = toDecimalString(roundTo(a, places), places);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** The measure a basis is stated in. */
function basisKey(basis: QuantityBasis | null, element: string | null): string {
  if (basis === 'dry_product') return 'dmt';
  if (basis === 'contained_metal' && element) return `el:${element}`;
  return 'wmt';
}

function basisLabel(basis: QuantityBasis | null, element: string | null): string {
  if (basis === 'dry_product') return 'DMT';
  if (basis === 'contained_metal' && element) return element;
  return 'WMT';
}

function statedText(
  quantity: string,
  unit: Unit,
  basis: QuantityBasis | null,
  element: string | null
): string {
  const on =
    basis === 'contained_metal'
      ? `contained ${element ?? 'metal'}`
      : basis === 'dry_product'
        ? 'DMT'
        : basis === 'wet_product'
          ? 'WMT'
          : '(no basis stated)';
  return `${trimmed(amount(quantity))} ${unit} ${on}`;
}

const valueOf = (f: Figures, key: string): Amount | null =>
  key === 'wmt'
    ? f.wmt
    : key === 'h2o'
      ? f.h2o
      : key === 'dmt'
        ? f.dmt
        : (f.elements.get(key.slice(3)) ?? null);

/**
 * Every measure from a quantity stated on a basis, through the item's typical analysis (H2O on NWW, each
 * element on NWW or NDW). Exact; a measure that needs a figure the analysis lacks stays null. A quantity
 * without a basis is read as wet product, as the exposure does (quantity-basis.ts).
 */
function fromBasis(
  quantityKg: Amount,
  basis: QuantityBasis | null,
  element: string | null,
  quality: QualityLine[],
  elements: string[]
): { figures: Figures; derived: string[] } {
  const line = (el: string) => quality.find((q) => q.element.toLowerCase() === el.toLowerCase());
  const water = line('H2O');
  const h2o = water ? amount(water.percentage) : null;
  const dry = h2o ? div(sub(HUNDRED, h2o), HUNDRED) : null;
  let wmt: Amount | null = null;
  let dmt: Amount | null = null;
  if (basis === 'dry_product') {
    dmt = quantityKg;
    wmt = dry && dry.num !== 0n ? div(quantityKg, dry) : null;
  } else if (basis === 'contained_metal' && element) {
    const own = line(element);
    const pct = own ? amount(own.percentage) : null;
    if (own && pct && pct.num !== 0n) {
      const product = div(mul(quantityKg, HUNDRED), pct);
      if (own.basis === 'NWW') {
        wmt = product;
        dmt = dry ? mul(product, dry) : null;
      } else {
        dmt = product;
        wmt = dry && dry.num !== 0n ? div(product, dry) : null;
      }
    }
  } else {
    wmt = quantityKg;
    dmt = dry ? mul(quantityKg, dry) : null;
  }
  const stated = basisKey(basis, element);
  const map = new Map<string, Amount>();
  for (const el of elements) {
    if (stated === `el:${el}`) {
      map.set(el, quantityKg);
      continue;
    }
    const l = line(el);
    if (!l) continue;
    const on = l.basis === 'NWW' ? wmt : dmt;
    if (on) map.set(el, div(mul(on, amount(l.percentage)), HUNDRED));
  }
  const figures: Figures = { wmt, h2o, dmt, elements: map };
  const derived = ['wmt', 'h2o', 'dmt', ...elements.map((e) => `el:${e}`)].filter(
    (k) => k !== stated && valueOf(figures, k) !== null
  );
  return { figures, derived };
}

const h2oOf = (wmt: Amount | null, dmt: Amount | null): Amount | null =>
  wmt && dmt && wmt.num !== 0n ? mul(div(sub(wmt, dmt), wmt), HUNDRED) : null;

/** What an invoice states: its weights, its water % and its contained metal per element, in kg. */
function invoiceFigures(invoice: InvoiceFigures): Figures {
  const wmt = amount(invoice.nwwKg);
  const dmt = amount(invoice.ndwKg);
  const elements = new Map<string, Amount>();
  if (invoice.printed) {
    for (const m of invoice.printed.containedMetals) {
      const unit = unitOfPrinted(m.unit);
      if (unit) elements.set(m.element, convert(amount(m.quantity), unit, 'kg'));
    }
  } else {
    for (const l of invoice.lines) elements.set(l.element, amount(l.containedKg));
  }
  const printedH2o = invoice.printed?.moisturePct;
  return {
    wmt: wmt.num === 0n ? null : wmt,
    dmt: dmt.num === 0n ? null : dmt,
    h2o: printedH2o ? amount(printedH2o) : h2oOf(wmt, dmt),
    elements,
  };
}

function invoiceElements(invoice: InvoiceFigures): string[] {
  return invoice.printed
    ? invoice.printed.containedMetals.map((m) => m.element)
    : invoice.lines.map((l) => l.element);
}

/** The delivery's declared figures in kg; null when it declares nothing. */
function declaredFigures(declared: Delivery['declared']): Figures | null {
  const elements = new Map<string, Amount>();
  for (const a of declared.assays) if (a.kg !== null) elements.set(a.element, amount(a.kg));
  const figures: Figures = {
    wmt: declared.nwwKg ? amount(declared.nwwKg) : null,
    dmt: declared.ndwKg ? amount(declared.ndwKg) : null,
    h2o: declared.h2oPct ? amount(declared.h2oPct) : null,
    elements,
  };
  return figures.wmt || figures.dmt || figures.h2o || elements.size > 0 ? figures : null;
}

/**
 * Σ of the lots: weights as weighed, contained metal from the lot's final analysis (FA) where it has one
 * (NDW lines on the dry weight, NWW lines on the wet weight), else the metal content recorded on the lot.
 */
function lotFigures(
  lots: TwoStepInput['lots'],
  finalAnalyses: TwoStepInput['finalAnalyses']
): { figures: Figures; withFa: number } {
  let wmt = ZERO;
  let dmt = ZERO;
  let withFa = 0;
  const elements = new Map<string, Amount>();
  const plus = (el: string, kg: Amount) => elements.set(el, add(elements.get(el) ?? ZERO, kg));
  for (const lot of lots) {
    const nww = amount(lot.nwwKg);
    const ndw = amount(lot.ndwKg);
    wmt = add(wmt, nww);
    dmt = add(dmt, ndw);
    const fa = finalAnalyses.find((a) => a.lotId === lot.id);
    const faLines = fa?.elements.filter((e) => e.element.toUpperCase() !== 'H2O') ?? [];
    if (fa) withFa += 1;
    const covered = new Set<string>();
    for (const line of faLines) {
      plus(
        line.element,
        div(mul(line.basis === 'NWW' ? nww : ndw, amount(line.percentage)), HUNDRED)
      );
      covered.add(line.element);
    }
    for (const e of lot.elements) if (!covered.has(e.element)) plus(e.element, amount(e.kg));
  }
  return { figures: { wmt, dmt, h2o: h2oOf(wmt, dmt), elements }, withFa };
}

function subtract(a: Figures, b: Figures): Figures {
  const minus = (x: Amount | null, y: Amount | null) => (x && y ? sub(x, y) : x);
  const elements = new Map<string, Amount>();
  for (const [el, kg] of a.elements) elements.set(el, minus(kg, b.elements.get(el) ?? null) ?? kg);
  return { wmt: minus(a.wmt, b.wmt), dmt: minus(a.dmt, b.dmt), h2o: a.h2o, elements };
}

function sum(list: Figures[]): Figures {
  const plus = (x: Amount | null, y: Amount | null) =>
    x === null ? y : y === null ? x : add(x, y);
  const elements = new Map<string, Amount>();
  let wmt: Amount | null = null;
  let dmt: Amount | null = null;
  for (const f of list) {
    wmt = plus(wmt, f.wmt);
    dmt = plus(dmt, f.dmt);
    for (const [el, kg] of f.elements) elements.set(el, add(elements.get(el) ?? ZERO, kg));
  }
  return { wmt, dmt, h2o: h2oOf(wmt, dmt), elements };
}

/** The two-step match of one invoice. */
export function twoStepMatch(input: TwoStepInput): TwoStepMatch {
  const { invoice, item, callOff, delivery, tolerancePct } = input;
  const tolerance = toleranceAmount(tolerancePct);
  const basis = item?.quantityBasis ?? null;
  const basisElement = basis === 'contained_metal' ? (item?.quantityBasisElement ?? null) : null;
  const key = basisKey(basis, basisElement);
  const itemUnit: Unit = item?.unit ?? 'mt';
  const unitOf = (el: string): Unit =>
    input.elementUnits?.[el] ?? (el.toLowerCase() === 'co' ? 'lb' : 'mt');

  const elements = [...invoiceElements(invoice)];
  if (basisElement && !elements.includes(basisElement)) elements.unshift(basisElement);
  const measures: TwoStepMeasure[] = [
    { key: 'wmt', label: 'WMT', unit: 'mt' },
    { key: 'h2o', label: 'H2O', unit: '%' },
    { key: 'dmt', label: 'DMT', unit: 'mt' },
    ...elements.map((el) => ({ key: `el:${el}`, label: `Contained ${el}`, unit: unitOf(el) })),
  ];
  /** A measure in its display unit (kg -> mt / lb; H2O stays %). */
  const shown = (f: Figures, k: string): Amount | null => {
    const v = valueOf(f, k);
    if (v === null) return null;
    if (k === 'h2o') return v;
    return convert(v, 'kg', k.startsWith('el:') ? unitOf(k.slice(3)) : 'mt');
  };
  const valuesOf = (f: Figures): StepValues =>
    Object.fromEntries(
      measures.map((m) => {
        const v = shown(f, m.key);
        return [m.key, v === null ? null : fixed(v)];
      })
    );
  const onBasis = (f: Figures): Amount | null => {
    const kg = valueOf(f, key);
    return kg === null ? null : convert(kg, 'kg', itemUnit);
  };
  const step = (
    s: Pick<TwoStepStep, 'key' | 'label' | 'reference' | 'source'> &
      Partial<Pick<TwoStepStep, 'missing' | 'note' | 'stated' | 'derived'>>,
    figures: Figures | null,
    net?: { already: Figures; net: Figures }
  ): TwoStepStep => {
    const b = figures ? onBasis(net?.net ?? figures) : null;
    return {
      missing: null,
      note: null,
      stated: null,
      derived: [],
      ...s,
      basisQuantity: b === null ? null : fixed(b),
      values: figures ? valuesOf(figures) : valuesOf(NONE),
      alreadyInvoiced: net ? valuesOf(net.already) : null,
      net: net ? valuesOf(net.net) : null,
    };
  };

  // ---- Contract
  const contractFig = item
    ? fromBasis(
        convert(amount(item.quantity), item.unit, 'kg'),
        basis,
        basisElement,
        item.quality,
        elements
      )
    : null;
  const contractStep = step(
    {
      key: 'contract',
      label: 'Contract',
      reference: input.contractNumber,
      source: 'Contract item quantity; the other figures from its typical analysis',
      stated: item
        ? statedText(item.quantity, item.unit, item.quantityBasis, item.quantityBasisElement)
        : null,
      derived: contractFig?.derived ?? [],
      ...(item
        ? {}
        : { missing: 'The contract has several items and no delivery says which one.' }),
      ...(item && basis === null
        ? {
            note: 'The contract states no quantity basis: its quantity is read as wet weight (WMT).',
          }
        : {}),
    },
    contractFig?.figures ?? null
  );

  // ---- Call-off (known through the delivery)
  let callOffFig: { figures: Figures; derived: string[] } | null = null;
  let callOffNote: string | null = null;
  if (callOff && item) {
    const coBasis = callOff.quantityBasis ?? basis;
    const coElement =
      coBasis === 'contained_metal' ? (callOff.quantityBasisElement ?? basisElement) : null;
    callOffFig = fromBasis(
      convert(amount(callOff.quantity), callOff.unit, 'kg'),
      coBasis,
      coElement,
      item.quality,
      elements
    );
    if (basisKey(coBasis, coElement) !== key) {
      callOffNote =
        valueOf(callOffFig.figures, key) === null
          ? `The call-off is stated on another basis and cannot be converted to the contract's: the typical analysis lacks a figure.`
          : `Converted from the call-off's own basis with the contract item's typical analysis.`;
    }
  }
  const callOffStep = step(
    {
      key: 'callOff',
      label: 'Call-off',
      reference: callOff?.number ?? null,
      source:
        "Call-off quantity on its own basis; the other figures from the item's typical analysis",
      stated: callOff
        ? statedText(
            callOff.quantity,
            callOff.unit,
            callOff.quantityBasis,
            callOff.quantityBasisElement
          )
        : null,
      derived: callOffFig?.derived ?? [],
      note: callOffNote,
      ...(callOff
        ? {}
        : {
            missing:
              'No delivery is linked to this invoice, so there is no call-off to compare with.',
          }),
    },
    callOffFig?.figures ?? null
  );

  // ---- Delivery: declared figures (provisional) or the lots with the final analysis (final)
  const provisional = invoice.kind !== 'final';
  const others = input.otherInvoices.filter((o) => o.id !== invoice.id);
  const sameKind = others.filter((o) => (o.kind === 'final') === !provisional);
  let deliveryFig: Figures | null = null;
  let deliveryNet: { already: Figures; net: Figures } | undefined;
  let deliveryMissing: string | null = null;
  let sourceText: string;
  if (provisional) {
    const declared = delivery ? declaredFigures(delivery.declared) : null;
    sourceText = delivery
      ? `Declared figures of delivery ${delivery.number}${
          delivery.declared.source ? ` (${DECLARED_SOURCE_LABELS[delivery.declared.source]})` : ''
        }`
      : 'Declared figures of the delivery';
    if (!delivery) deliveryMissing = 'No delivery is linked to this invoice.';
    else if (!declared) deliveryMissing = `Delivery ${delivery.number} has no declared figures.`;
    else {
      deliveryFig = declared;
      if (sameKind.length > 0) {
        const already = sum(sameKind.map(invoiceFigures));
        deliveryNet = { already, net: subtract(declared, already) };
      }
    }
  } else {
    const { figures, withFa } = lotFigures(input.lots, input.finalAnalyses);
    const n = input.lots.length;
    sourceText = delivery
      ? `Lots of delivery ${delivery.number} (${n} ${n === 1 ? 'lot' : 'lots'}) with the final analysis (FA) of ${withFa} of ${n}${
          withFa < n ? '; the metal content recorded on the lot for the others' : ''
        }. The provisional payments are deducted in the settlement.`
      : 'Lots of the delivery and the final analysis';
    if (!delivery) deliveryMissing = 'No delivery is linked to this invoice.';
    else if (n === 0) deliveryMissing = `Delivery ${delivery.number} has no lots yet.`;
    else deliveryFig = figures;
  }
  const deliveryStep = step(
    {
      key: 'delivery',
      label: provisional ? 'Delivery (declared)' : 'Delivery (lots)',
      reference: delivery?.number ?? null,
      source: sourceText,
      missing: deliveryMissing,
      ...(deliveryNet
        ? {
            note: `Less ${sameKind.length} other provisional ${
              sameKind.length === 1 ? 'invoice' : 'invoices'
            } of this delivery: ${sameKind.map((o) => o.externalNumber ?? o.number).join(', ')}.`,
          }
        : {}),
    },
    deliveryFig,
    deliveryNet
  );

  // ---- Invoice
  const invoiceFig = invoiceFigures(invoice);
  const invoiceStep = step(
    {
      key: 'invoice',
      label: provisional ? 'Provisional invoice' : 'Final invoice',
      reference: invoice.externalNumber ?? invoice.number,
      source: invoice.printed ? 'As printed on the invoice' : 'Invoice figures',
    },
    invoiceFig
  );

  // ---- Pairs
  const compared = new Map<TwoStepStepKey, Figures | null>([
    ['contract', contractFig?.figures ?? null],
    ['callOff', callOffFig?.figures ?? null],
    ['delivery', deliveryNet?.net ?? deliveryFig],
    ['invoice', invoiceFig],
  ]);
  const steps = [contractStep, callOffStep, deliveryStep, invoiceStep];
  const pair = (from: TwoStepStep, to: TwoStepStep): TwoStepPair => {
    const a = compared.get(from.key) ?? null;
    const b = compared.get(to.key) ?? null;
    const missing = from.missing ?? to.missing;
    const rows: TwoStepPairRow[] = measures.map((m) => {
      const x = a && !missing ? shown(a, m.key) : null;
      const y = b && !missing ? shown(b, m.key) : null;
      const both = x !== null && y !== null;
      return {
        key: m.key,
        basis: m.key === key,
        from: x === null ? null : fixed(x),
        to: y === null ? null : fixed(y),
        difference: both ? fixed(sub(y, x)) : null,
        deviationPct: both ? deviationText(x, y) : null,
        status: !both ? 'not_comparable' : exceeds(x, y, tolerance) ? 'flagged' : 'ok',
      };
    });
    return {
      from: from.key,
      to: to.key,
      label: `${from.label} → ${to.label}`,
      missing,
      rows,
      flagged: rows.filter((r) => r.status === 'flagged').length,
    };
  };
  const pairs = [
    pair(contractStep, callOffStep),
    pair(callOffStep, deliveryStep),
    pair(deliveryStep, invoiceStep),
  ];

  // ---- Contract tolerance band
  let band: ToleranceBand | null = null;
  if (item) {
    const contracted = amount(item.quantity);
    const tol = amount(item.tolerancePct || '0');
    const min = mul(contracted, div(sub(HUNDRED, tol), HUNDRED));
    const max = mul(contracted, div(add(HUNDRED, tol), HUNDRED));
    const invoiced = onBasis(invoiceFig);
    const within =
      invoiced === null ? null : compare(invoiced, min) >= 0 && compare(invoiced, max) <= 0;
    const dev = invoiced === null ? null : deviationText(contracted, invoiced);
    const label = basisLabel(basis, basisElement);
    const devShown =
      dev === null ? '' : `${dev.startsWith('-') ? '' : '+'}${trimmed(amount(dev), 2)}%`;
    band = {
      basisLabel: label,
      unit: itemUnit,
      contracted: trimmed(contracted),
      tolerancePct: trimmed(tol),
      optionHolder: item.toleranceOption,
      min: trimmed(min),
      max: trimmed(max),
      invoiced: invoiced === null ? null : trimmed(invoiced),
      deviationPct: dev,
      within,
      text:
        invoiced === null
          ? `The invoice does not state its ${label} quantity: it cannot be placed in ${trimmed(min)}–${trimmed(max)} ${itemUnit}.`
          : `${trimmed(invoiced)} ${itemUnit} ${label}, ${within ? 'within' : 'outside'} ${trimmed(min)}–${trimmed(max)} ${itemUnit} (${devShown} vs ${trimmed(contracted)})`,
    };
  }

  // ---- Double invoicing
  const thisFig = invoiceFig;
  const onBasisText = (f: Figures) => {
    const v = onBasis(f);
    return v === null ? null : fixed(v);
  };
  const otherRows: OtherInvoiceOnDelivery[] = sameKind.map((o) => {
    const fig = invoiceFigures(o);
    const sameFigures =
      fig.wmt !== null &&
      thisFig.wmt !== null &&
      equals(fig.wmt, thisFig.wmt) &&
      fig.dmt !== null &&
      thisFig.dmt !== null &&
      equals(fig.dmt, thisFig.dmt) &&
      onBasisText(fig) === onBasisText(thisFig);
    return {
      id: o.id,
      number: o.number,
      externalNumber: o.externalNumber,
      kind: o.kind,
      invoiceDate: o.invoiceDate,
      basisQuantity: onBasisText(fig),
      duplicateOf: same(o.externalNumber?.trim(), invoice.externalNumber?.trim())
        ? 'the same vendor invoice number'
        : sameFigures
          ? 'the same WMT, DMT and quantity'
          : null,
    };
  });
  const reasons: string[] = [];
  for (const o of otherRows) {
    if (o.duplicateOf) {
      reasons.push(`${o.externalNumber ?? o.number} has ${o.duplicateOf} as this invoice.`);
    }
  }
  let invoicedTotal: string | null = null;
  let declaredText: string | null = null;
  let limitText: string | null = null;
  if (!delivery) {
    // nothing to look for
  } else if (provisional) {
    const all = onBasis(sum([thisFig, ...sameKind.map(invoiceFigures)]));
    const declaredQty = deliveryFig ? onBasis(deliveryFig) : null;
    invoicedTotal = all === null ? null : fixed(all);
    if (declaredQty !== null) {
      const limit = mul(declaredQty, div(add(HUNDRED, tolerance), HUNDRED));
      declaredText = fixed(declaredQty);
      limitText = fixed(limit);
      if (all !== null && compare(all, limit) > 0 && sameKind.length > 0) {
        reasons.push(
          `The provisional invoices of delivery ${delivery.number} together invoice ${trimmed(all)} ${itemUnit} ${basisLabel(basis, basisElement)}, more than the ${trimmed(declaredQty)} declared plus ${tolerancePct}%.`
        );
      }
    }
  } else {
    for (const o of otherRows) {
      if (!o.duplicateOf) {
        reasons.push(
          `Delivery ${delivery.number} is already invoiced finally on ${o.externalNumber ?? o.number}.`
        );
      }
    }
  }
  const flagged = reasons.length > 0;
  const doubleInvoicing: DoubleInvoicing = {
    checked: delivery !== null,
    flagged,
    reasons,
    others: otherRows,
    invoicedTotal,
    declared: declaredText,
    limit: limitText,
    text: !delivery
      ? 'No delivery is linked: other invoices of the delivery cannot be looked for.'
      : flagged
        ? 'Double invoicing: ' + reasons.join(' ')
        : sameKind.length === 0
          ? `No other ${provisional ? 'provisional' : 'final'} invoice on delivery ${delivery.number}.`
          : provisional && declaredText === null
            ? `The provisional invoices of delivery ${delivery.number} cannot be checked against its declared quantity: it has none on the contract basis.`
            : `No double invoicing on delivery ${delivery.number}.`,
  };

  return {
    kind: invoice.kind,
    source: provisional ? 'declared' : 'lots',
    sourceText,
    basis: { basis, element: basisElement, label: basisLabel(basis, basisElement), unit: itemUnit },
    tolerancePct,
    measures,
    steps,
    pairs,
    band,
    doubleInvoicing,
    flagged:
      pairs.reduce((n, p) => n + p.flagged, 0) +
      (band?.within === false ? 1 : 0) +
      (flagged ? 1 : 0),
  };
}
