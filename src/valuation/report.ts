/**
 * The Metal Report of a valuation run, per metal, in the layout and with the formulas of the workbook sheet
 * "Metal Report" (Hedgile_Hackaton_20261121.xlsx). Pure and browser-safe.
 *
 * Every figure is an exact decimal worked out from the run's lines (quantity x price); nothing is rounded
 * until the figure is written out: kg at 5 decimals, USD at 2, USD/kg at 6. The ending inventory is valued
 * with the company's valuation method; only WAVG (weighted average, the workbook's) is built: the sheet
 * itself notes the formula "will need to be updated for other valuation principles (batch, LIFO, FIFO)".
 *
 * Rows that are sums of lines ("lines" in `drill`) can be opened down to those lines; the rows that
 * match purchases against sales (commitments balance, open positions, short and long) are worked out from
 * other rows, and say which.
 */
import {
  add,
  amount,
  div,
  mul,
  roundQuantity,
  roundTo,
  sub,
  toDecimalString,
  type Amount,
} from '../units/decimal';
import type { SupportedMethod } from './method';
import { bucketOf, lineValue, type Bucket, type LineKind, type RunLine, type Side } from './lines';

/** One part of what a row adds up: the lines of a side, kind and bucket, counted with a sign. */
export interface DrillPart {
  side: Side;
  kind: LineKind;
  bucket: Bucket;
  sign: 1 | -1;
}

export interface DrillSpec {
  parts: DrillPart[];
  /**
   * lines: the figure is the sum of the listed lines (quantity x line price).
   * unit-price: the quantities add up and each line is valued at the row's unit price (weighted average).
   * derived: the figure is worked out from other rows; the lines are the ones those rows add up.
   */
  basis: 'lines' | 'unit-price' | 'derived';
  /** For derived rows: the rows it is worked out from. */
  derivedFrom?: string[];
}

export interface ReportRow {
  key: string;
  label: string;
  section: string;
  /** Section headers and totals are shown bold. */
  total: boolean;
  /** kg of metal; null on a header without figures. */
  kg: string | null;
  /** USD; null on rows that only have a volume. */
  valueUsd: string | null;
  /** USD per kg of metal; null on rows that only have a volume. */
  unitPrice: string | null;
  /** The unit price to 12 decimals: what a drill-down values the lines of a weighted-average row at. */
  unitPriceExact: string | null;
  /** The formula as plain text (the figure's provenance). */
  formula: string;
  /** Null: the row is an entered input (opening inventory, strategic movements) or a check. */
  drill: DrillSpec | null;
}

export interface GraphStack {
  key: string;
  label: string;
  /** Whole kg of metal, as in the sheet's graph data; negative stacks (the short position) go below the axis. */
  kg: string;
}

export interface MetalReport {
  metal: string;
  closingRate: string;
  closingDate: string;
  method: SupportedMethod;
  rows: ReportRow[];
  graph: { purchases: GraphStack[]; sales: GraphStack[] };
}

export interface Position {
  kg: string;
  valueUsd: string;
}

/** What the report cannot work out from lines yet: starting inventory and strategic inventory movements. */
export interface ReportInputs {
  startStrategic?: Position;
  startCurrentFixed?: Position;
  startCurrentNotFixed?: Position;
  strategicBuildUp?: Position;
  strategicBuildDown?: Position;
}

interface Fig {
  kg: Amount;
  value: Amount;
}
const ZERO = amount('0');
const fig = (kg: Amount = ZERO, value: Amount = ZERO): Fig => ({ kg, value });
const figOf = (p: Position | undefined): Fig => (p ? fig(amount(p.kg), amount(p.valueUsd)) : fig());
const plus = (a: Fig, b: Fig): Fig => fig(add(a.kg, b.kg), add(a.value, b.value));
const isZero = (a: Amount): boolean => a.num === 0n;
const positive = (a: Amount): boolean => a.num > 0n;
const negative = (a: Amount): boolean => a.num < 0n;
const min = (a: Amount, b: Amount): Amount => (sub(a, b).num <= 0n ? a : b);
const neg = (a: Amount): Amount => sub(ZERO, a);

const bucketKey = (side: Side, kind: LineKind, bucket: Bucket) => `${side}|${kind}|${bucket}`;

/** Quantity and value of the lines of a bucket (reversal lines count negative: they net the lines they reverse). */
function totalsByBucket(lines: readonly RunLine[]): Map<string, Fig> {
  const totals = new Map<string, Fig>();
  for (const line of lines) {
    const key = bucketKey(line.side, line.lineKind, bucketOf(line));
    const current = totals.get(key) ?? fig();
    totals.set(
      key,
      fig(add(current.kg, amount(line.quantityKg)), add(current.value, lineValue(line)))
    );
  }
  return totals;
}

interface Def {
  key: string;
  label: string;
  section: string;
  total?: boolean;
  /** Volume-only rows show no value and no unit price. */
  volumeOnly?: boolean;
  formula: string;
  drill: DrillSpec | null;
}

const part = (side: Side, kind: LineKind, bucket: Bucket, sign: 1 | -1 = 1): DrillPart => ({
  side,
  kind,
  bucket,
  sign,
});
const linesOf = (...parts: DrillPart[]): DrillSpec => ({ parts, basis: 'lines' });

const PURCHASES_DF = part('buy', 'physical', 'delivered_fixed');
const PURCHASES_DN = part('buy', 'physical', 'delivered_not_fixed');
const SALES_DF = part('sell', 'physical', 'delivered_fixed');
const SALES_DN = part('sell', 'physical', 'delivered_not_fixed');
const PC_PHYS = part('buy', 'physical', 'open_fixed');
const PC_PAPER = part('buy', 'paper', 'open_fixed');
const SC_PHYS = part('sell', 'physical', 'open_fixed');
const SC_PAPER = part('sell', 'paper', 'open_fixed');

const derived = (parts: DrillPart[], from: string[]): DrillSpec => ({
  parts,
  basis: 'derived',
  derivedFrom: from,
});
const ALL_POSITION = [
  PURCHASES_DF,
  part('sell', 'physical', 'delivered_fixed', -1),
  PC_PHYS,
  PC_PAPER,
  SC_PHYS,
  SC_PAPER,
];

/** The rows in the order of the sheet. */
export const REPORT_ROWS: readonly Def[] = [
  {
    key: 'start.total',
    label: 'STARTING INVENTORY',
    section: 'Starting inventory',
    total: true,
    formula: 'strategic + current & fixed + current & not yet fixed',
    drill: null,
  },
  {
    key: 'start.strategic',
    label: 'Strategic Inventory',
    section: 'Starting inventory',
    formula: 'entered',
    drill: null,
  },
  {
    key: 'start.currentFixed',
    label: 'Current & Fixed',
    section: 'Starting inventory',
    formula: 'entered',
    drill: null,
  },
  {
    key: 'start.currentNotFixed',
    label: 'Current & Not Yet Fixed',
    section: 'Starting inventory',
    formula: 'entered',
    drill: null,
  },

  {
    key: 'purchases.total',
    label: 'PURCHASES',
    section: 'Purchases',
    total: true,
    formula: 'delivered & fixed + delivered & not yet fixed',
    drill: linesOf(PURCHASES_DF, PURCHASES_DN),
  },
  {
    key: 'purchases.deliveredFixed',
    label: 'Delivered & Fixed',
    section: 'Purchases',
    formula:
      'Σ quantity × fixed price of the purchase lines delivered on or before the run date whose quote day is fixed',
    drill: linesOf(PURCHASES_DF),
  },
  {
    key: 'purchases.deliveredNotFixed',
    label: 'Delivered & Not Yet Fixed',
    section: 'Purchases',
    formula:
      'Σ quantity × closing rate of the purchase lines delivered whose quote day is not fixed yet',
    drill: linesOf(PURCHASES_DN),
  },

  {
    key: 'sales.total',
    label: 'SALES',
    section: 'Sales',
    total: true,
    formula: 'delivered & fixed + delivered & not yet fixed',
    drill: linesOf(SALES_DF, SALES_DN),
  },
  {
    key: 'sales.deliveredFixed',
    label: 'Delivered & Fixed',
    section: 'Sales',
    formula:
      'Σ quantity × fixed price of the sales lines delivered on or before the run date whose quote day is fixed',
    drill: linesOf(SALES_DF),
  },
  {
    key: 'sales.deliveredNotFixed',
    label: 'Delivered & Not Yet Fixed',
    section: 'Sales',
    formula:
      'Σ quantity × closing rate of the sales lines delivered whose quote day is not fixed yet',
    drill: linesOf(SALES_DN),
  },

  {
    key: 'strategic.total',
    label: 'STRATEGIC INVENTORY',
    section: 'Strategic inventory',
    total: true,
    formula: 'build-up − build-down',
    drill: null,
  },
  {
    key: 'strategic.buildUp',
    label: 'Build-up',
    section: 'Strategic inventory',
    formula:
      'Σ strategic inventory build-ups of the company posted on or before the run date (Hedging > Strategic Inventory)',
    drill: null,
  },
  {
    key: 'strategic.buildDown',
    label: 'Build-down',
    section: 'Strategic inventory',
    formula: 'entered',
    drill: null,
  },

  {
    key: 'ending.total',
    label: 'ENDING INVENTORY',
    section: 'Ending inventory',
    total: true,
    formula: 'current & fixed + current & not yet fixed',
    drill: {
      parts: [
        PURCHASES_DF,
        part('sell', 'physical', 'delivered_fixed', -1),
        PURCHASES_DN,
        part('sell', 'physical', 'delivered_not_fixed', -1),
      ],
      basis: 'derived',
      derivedFrom: ['ending.currentFixed', 'ending.currentNotFixed'],
    },
  },
  {
    key: 'ending.strategic',
    label: 'Strategic Inventory',
    section: 'Ending inventory',
    formula: 'starting + build-up − build-down',
    drill: null,
  },
  {
    key: 'ending.currentFixed',
    label: 'Current & Fixed',
    section: 'Ending inventory',
    formula:
      'WAVG: (starting + purchases delivered & fixed value) / (starting + purchases delivered & fixed kg) × (starting + purchases − sales delivered & fixed kg − strategic build-up + build-down)',
    drill: {
      parts: [PURCHASES_DF, part('sell', 'physical', 'delivered_fixed', -1)],
      basis: 'unit-price',
    },
  },
  {
    key: 'ending.currentNotFixed',
    label: 'Current & Not Yet Fixed',
    section: 'Ending inventory',
    formula: '(starting + purchases − sales delivered & not yet fixed) at the closing rate',
    drill: linesOf(PURCHASES_DN, part('sell', 'physical', 'delivered_not_fixed', -1)),
  },
  {
    key: 'ending.check',
    label: 'Check',
    section: 'Ending inventory',
    volumeOnly: true,
    formula:
      'starting + purchases − sales − ending inventory − strategic inventory (0 when the report adds up)',
    drill: null,
  },

  {
    key: 'purchaseCommitments.physical',
    label: 'Purchase Commitments (Physical)',
    section: 'Commitments',
    formula:
      'Σ quantity × fixed price of the physical purchase lines not yet delivered whose quote day is fixed',
    drill: linesOf(PC_PHYS),
  },
  {
    key: 'purchaseCommitments.paper',
    label: 'Purchase Commitments (Paper)',
    section: 'Commitments',
    formula:
      'Σ quantity × fixed price of the paper purchase lines not yet delivered whose quote day is fixed',
    drill: linesOf(PC_PAPER),
  },
  {
    key: 'purchaseCommitments.total',
    label: 'Purchase Commitments (Total)',
    section: 'Commitments',
    total: true,
    formula: 'physical + paper',
    drill: linesOf(PC_PHYS, PC_PAPER),
  },
  {
    key: 'salesCommitments.physical',
    label: 'Sales Commitments (Physical)',
    section: 'Commitments',
    formula:
      'Σ quantity × fixed price of the physical sales lines not yet delivered whose quote day is fixed',
    drill: linesOf(SC_PHYS),
  },
  {
    key: 'salesCommitments.paper',
    label: 'Sales Commitments (Paper)',
    section: 'Commitments',
    formula:
      'Σ quantity × fixed price of the paper sales lines not yet delivered whose quote day is fixed',
    drill: linesOf(SC_PAPER),
  },
  {
    key: 'salesCommitments.total',
    label: 'Sales Commitments (Total)',
    section: 'Commitments',
    total: true,
    formula: 'physical + paper',
    drill: linesOf(SC_PHYS, SC_PAPER),
  },

  {
    key: 'commitmentsBalance',
    label: 'COMMITMENTS BALANCE',
    section: 'Open positions',
    total: true,
    formula:
      'kg: the smaller of purchase and sales commitments; unit price: sales − purchase commitments price',
    drill: derived(
      [PC_PHYS, PC_PAPER, SC_PHYS, SC_PAPER],
      ['purchaseCommitments.total', 'salesCommitments.total']
    ),
  },
  {
    key: 'dfVsCommitments',
    label: 'DF VS COMMITMENTS BALANCE',
    section: 'Open positions',
    total: true,
    formula: 'delivered & fixed stock matched against the opposite commitments',
    drill: derived(ALL_POSITION, [
      'ending.currentFixed',
      'purchaseCommitments.total',
      'salesCommitments.total',
      'commitmentsBalance',
    ]),
  },
  {
    key: 'openCurrentFixed',
    label: 'OPEN CURRENT & FIXED',
    section: 'Open positions',
    total: true,
    formula:
      'ending current & fixed less what commitments match; value at closing rate − WAVG price',
    drill: derived(ALL_POSITION, ['ending.currentFixed', 'dfVsCommitments']),
  },
  {
    key: 'openPurchaseCommitments',
    label: 'OPEN PURCHASE COMMITMENTS',
    section: 'Open positions',
    total: true,
    formula:
      'purchase commitments not matched by sales commitments or stock; value at closing rate − purchase price',
    drill: derived(ALL_POSITION, [
      'purchaseCommitments.total',
      'commitmentsBalance',
      'dfVsCommitments',
    ]),
  },
  {
    key: 'openSalesCommitments',
    label: 'OPEN SALES COMMITMENTS',
    section: 'Open positions',
    total: true,
    formula:
      'sales commitments not matched by purchase commitments or stock; value at closing rate − sales price',
    drill: derived(ALL_POSITION, [
      'salesCommitments.total',
      'commitmentsBalance',
      'dfVsCommitments',
    ]),
  },

  {
    key: 'shortPhysical',
    label: 'SHORT PHYSICAL',
    section: 'Position',
    total: true,
    volumeOnly: true,
    formula: 'when stock plus purchase commitments minus sales commitments is below zero',
    drill: derived(ALL_POSITION, [
      'ending.currentFixed',
      'purchaseCommitments.physical',
      'salesCommitments.physical',
    ]),
  },
  {
    key: 'longPhysical',
    label: 'LONG PHYSICAL',
    section: 'Position',
    total: true,
    volumeOnly: true,
    formula: 'stock plus purchase commitments minus sales commitments when above zero',
    drill: derived(ALL_POSITION, [
      'ending.currentFixed',
      'purchaseCommitments.physical',
      'salesCommitments.physical',
    ]),
  },
  {
    key: 'shortPaper',
    label: 'SHORT PAPER',
    section: 'Position',
    total: true,
    volumeOnly: true,
    formula: 'paper sales commitments above paper purchase commitments',
    drill: derived([PC_PAPER, SC_PAPER], ['purchaseCommitments.paper', 'salesCommitments.paper']),
  },
  {
    key: 'longPaper',
    label: 'LONG PAPER',
    section: 'Position',
    total: true,
    volumeOnly: true,
    formula: 'paper purchase commitments above paper sales commitments',
    drill: derived([PC_PAPER, SC_PAPER], ['purchaseCommitments.paper', 'salesCommitments.paper']),
  },
  {
    key: 'shortNet',
    label: 'SHORT NET',
    section: 'Position',
    total: true,
    volumeOnly: true,
    formula: 'open current & fixed + open sales commitments when not above zero',
    drill: derived(ALL_POSITION, ['openCurrentFixed', 'openSalesCommitments']),
  },
  {
    key: 'longNet',
    label: 'LONG NET',
    section: 'Position',
    total: true,
    volumeOnly: true,
    formula: 'open current & fixed + open purchase commitments when not below zero',
    drill: derived(ALL_POSITION, ['openCurrentFixed', 'openPurchaseCommitments']),
  },
];

export interface ReportSource {
  metal: string;
  /** USD per kg: the last known quote on the run date. */
  closingRate: string;
  closingDate: string;
  method: SupportedMethod;
  /** The run's lines of this metal. */
  lines: readonly RunLine[];
  inputs?: ReportInputs;
}

const kgText = (a: Amount) => toDecimalString(a, 5);
const usdText = (a: Amount) => toDecimalString(a, 2);
const unitText = (a: Amount) => toDecimalString(a, 6);

/** Builds the Metal Report of one metal. */
export function buildMetalReport(source: ReportSource): MetalReport {
  const closing = amount(source.closingRate);
  const totals = totalsByBucket(source.lines);
  const get = (side: Side, kind: LineKind, bucket: Bucket): Fig =>
    totals.get(bucketKey(side, kind, bucket)) ?? fig();
  /** Unit price of a figure; 0 without volume, or the closing rate where the sheet says so. */
  const unit = (f: Fig, whenZero: Amount = ZERO): Amount =>
    isZero(f.kg) ? whenZero : div(f.value, f.kg);

  const inputs = source.inputs ?? {};
  const f: Record<string, Fig> = {};
  const unitOf: Record<string, Amount> = {};

  // Starting inventory (entered) and the strategic movements (entered)
  f['start.strategic'] = figOf(inputs.startStrategic);
  f['start.currentFixed'] = figOf(inputs.startCurrentFixed);
  f['start.currentNotFixed'] = figOf(inputs.startCurrentNotFixed);
  f['start.total'] = plus(
    plus(f['start.strategic'] as Fig, f['start.currentFixed'] as Fig),
    f['start.currentNotFixed'] as Fig
  );
  f['strategic.buildUp'] = figOf(inputs.strategicBuildUp);
  f['strategic.buildDown'] = figOf(inputs.strategicBuildDown);
  f['strategic.total'] = fig(
    sub((f['strategic.buildUp'] as Fig).kg, (f['strategic.buildDown'] as Fig).kg),
    sub((f['strategic.buildUp'] as Fig).value, (f['strategic.buildDown'] as Fig).value)
  );

  // Purchases and sales
  f['purchases.deliveredFixed'] = get('buy', 'physical', 'delivered_fixed');
  f['purchases.deliveredNotFixed'] = get('buy', 'physical', 'delivered_not_fixed');
  f['purchases.total'] = plus(
    f['purchases.deliveredFixed'] as Fig,
    f['purchases.deliveredNotFixed'] as Fig
  );
  f['sales.deliveredFixed'] = get('sell', 'physical', 'delivered_fixed');
  f['sales.deliveredNotFixed'] = get('sell', 'physical', 'delivered_not_fixed');
  f['sales.total'] = plus(f['sales.deliveredFixed'] as Fig, f['sales.deliveredNotFixed'] as Fig);

  // Ending inventory: WAVG for current & fixed, the closing rate for current & not yet fixed
  const s0 = f['start.currentFixed'] as Fig;
  const pDF = f['purchases.deliveredFixed'] as Fig;
  const sDF = f['sales.deliveredFixed'] as Fig;
  const up = f['strategic.buildUp'] as Fig;
  const down = f['strategic.buildDown'] as Fig;
  const endFixedKg = add(sub(sub(add(s0.kg, pDF.kg), sDF.kg), up.kg), down.kg);
  const poolKg = add(s0.kg, pDF.kg);
  const endFixedValue = isZero(poolKg)
    ? ZERO
    : mul(div(add(s0.value, pDF.value), poolKg), endFixedKg);
  f['ending.currentFixed'] = fig(endFixedKg, endFixedValue);
  const endNotFixedKg = sub(
    add((f['start.currentNotFixed'] as Fig).kg, (f['purchases.deliveredNotFixed'] as Fig).kg),
    (f['sales.deliveredNotFixed'] as Fig).kg
  );
  const endNotFixedValue = sub(
    add((f['start.currentNotFixed'] as Fig).value, (f['purchases.deliveredNotFixed'] as Fig).value),
    (f['sales.deliveredNotFixed'] as Fig).value
  );
  f['ending.currentNotFixed'] = fig(endNotFixedKg, endNotFixedValue);
  f['ending.strategic'] = fig(
    sub(add((f['start.strategic'] as Fig).kg, up.kg), down.kg),
    sub(add((f['start.strategic'] as Fig).value, up.value), down.value)
  );
  f['ending.total'] = plus(f['ending.currentFixed'] as Fig, f['ending.currentNotFixed'] as Fig);
  f['ending.check'] = fig(
    sub(
      sub(
        sub(
          add((f['start.total'] as Fig).kg, (f['purchases.total'] as Fig).kg),
          (f['sales.total'] as Fig).kg
        ),
        (f['ending.total'] as Fig).kg
      ),
      (f['ending.strategic'] as Fig).kg
    )
  );

  // Commitments
  f['purchaseCommitments.physical'] = get('buy', 'physical', 'open_fixed');
  f['purchaseCommitments.paper'] = get('buy', 'paper', 'open_fixed');
  f['purchaseCommitments.total'] = plus(
    f['purchaseCommitments.physical'] as Fig,
    f['purchaseCommitments.paper'] as Fig
  );
  f['salesCommitments.physical'] = get('sell', 'physical', 'open_fixed');
  f['salesCommitments.paper'] = get('sell', 'paper', 'open_fixed');
  f['salesCommitments.total'] = plus(
    f['salesCommitments.physical'] as Fig,
    f['salesCommitments.paper'] as Fig
  );

  // Unit prices of the figures worked out so far
  for (const key of Object.keys(f)) unitOf[key] = unit(f[key] as Fig);
  for (const key of [
    'purchases.deliveredNotFixed',
    'sales.deliveredNotFixed',
    'ending.currentNotFixed',
  ]) {
    unitOf[key] = unit(f[key] as Fig, closing);
  }
  unitOf['ending.currentNotFixed'] = closing;
  unitOf['ending.check'] = ZERO;

  // Matching purchases against sales
  const pc = f['purchaseCommitments.total'] as Fig;
  const sc = f['salesCommitments.total'] as Fig;
  const pcPhys = f['purchaseCommitments.physical'] as Fig;
  const scPhys = f['salesCommitments.physical'] as Fig;
  const pcPaper = f['purchaseCommitments.paper'] as Fig;
  const scPaper = f['salesCommitments.paper'] as Fig;
  const stock = f['ending.currentFixed'] as Fig;
  const uPc = unitOf['purchaseCommitments.total'] as Amount;
  const uSc = unitOf['salesCommitments.total'] as Amount;
  const uStock = unitOf['ending.currentFixed'] as Amount;

  const balanceKg = min(pc.kg, sc.kg);
  const balanceUnit = sub(uSc, uPc);
  f['commitmentsBalance'] = fig(balanceKg, mul(balanceKg, balanceUnit));
  unitOf['commitmentsBalance'] = balanceUnit;

  const dfKg = positive(stock.kg)
    ? min(stock.kg, sub(sc.kg, balanceKg))
    : min(neg(stock.kg), sub(pc.kg, balanceKg));
  const dfUnit = positive(stock.kg) ? sub(uSc, uStock) : sub(uStock, uPc);
  f['dfVsCommitments'] = fig(dfKg, mul(dfKg, dfUnit));
  unitOf['dfVsCommitments'] = dfUnit;

  const openFixedKg = positive(stock.kg) ? sub(stock.kg, dfKg) : add(stock.kg, dfKg);
  const openFixedUnit = sub(closing, uStock);
  f['openCurrentFixed'] = fig(openFixedKg, mul(openFixedKg, openFixedUnit));
  unitOf['openCurrentFixed'] = openFixedUnit;

  const openPcKg = isZero(sub(pc.kg, balanceKg)) ? ZERO : sub(sub(pc.kg, balanceKg), dfKg);
  const openPcUnit = sub(closing, uPc);
  f['openPurchaseCommitments'] = fig(openPcKg, mul(openPcKg, openPcUnit));
  unitOf['openPurchaseCommitments'] = openPcUnit;

  const openScKg = isZero(sub(sc.kg, balanceKg))
    ? ZERO
    : add(sub(neg(sc.kg), neg(balanceKg)), dfKg);
  const openScUnit = sub(closing, uSc);
  f['openSalesCommitments'] = fig(openScKg, mul(openScKg, openScUnit));
  unitOf['openSalesCommitments'] = openScUnit;

  const shortPhysicalKg =
    negative(stock.kg) && negative(sub(add(stock.kg, scPhys.kg), pcPhys.kg))
      ? add(sub(stock.kg, scPhys.kg), pcPhys.kg)
      : ZERO;
  const netPhysical = sub(add(stock.kg, pcPhys.kg), scPhys.kg);
  const longPhysicalKg = positive(stock.kg) || positive(netPhysical) ? netPhysical : ZERO;
  const shortPaperKg = sub(scPaper.kg, pcPaper.kg).num > 0n ? sub(pcPaper.kg, scPaper.kg) : ZERO;
  const longPaperKg = sub(pcPaper.kg, scPaper.kg).num > 0n ? sub(pcPaper.kg, scPaper.kg) : ZERO;
  const netShort = add(openFixedKg, openScKg);
  const shortNetKg = netShort.num <= 0n ? netShort : ZERO;
  const netLong = add(openFixedKg, (f['openPurchaseCommitments'] as Fig).kg);
  const longNetKg = netLong.num >= 0n ? netLong : ZERO;
  f['shortPhysical'] = fig(shortPhysicalKg);
  f['longPhysical'] = fig(longPhysicalKg);
  f['shortPaper'] = fig(shortPaperKg);
  f['longPaper'] = fig(longPaperKg);
  f['shortNet'] = fig(shortNetKg);
  f['longNet'] = fig(longNetKg);

  const rows: ReportRow[] = REPORT_ROWS.map((def) => {
    const figure = f[def.key] as Fig;
    return {
      key: def.key,
      label: def.label,
      section: def.section,
      total: def.total ?? false,
      kg: kgText(roundQuantity(figure.kg)),
      valueUsd: def.volumeOnly ? null : usdText(figure.value),
      unitPrice: def.volumeOnly ? null : unitText(unitOf[def.key] ?? ZERO),
      unitPriceExact: def.volumeOnly ? null : toDecimalString(unitOf[def.key] ?? ZERO, 12),
      formula: def.formula,
      drill: def.drill,
    };
  });

  const whole = (a: Amount) => toDecimalString(roundTo(a, 0), 0);
  const currentFixedStack = positive((f['openCurrentFixed'] as Fig).kg) ? stock.kg : ZERO;
  return {
    metal: source.metal,
    closingRate: toDecimalString(closing, 6),
    closingDate: source.closingDate,
    method: source.method,
    rows,
    graph: {
      purchases: [
        { key: 'currentFixed', label: 'Current & Fixed', kg: whole(currentFixedStack) },
        {
          key: 'purchaseCommitmentsPhysical',
          label: 'Purchase Commitments (Physical)',
          kg: whole(pcPhys.kg),
        },
        {
          key: 'purchaseCommitmentsPaper',
          label: 'Purchase Commitments (Paper)',
          kg: whole(pcPaper.kg),
        },
        { key: 'shortPosition', label: 'Short Position', kg: whole(shortNetKg) },
      ],
      sales: [
        {
          key: 'currentFixed',
          label: 'Current & Fixed',
          kg: whole(negative(stock.kg) ? neg(stock.kg) : ZERO),
        },
        {
          key: 'salesCommitmentsPhysical',
          label: 'Sales Commitments (Physical)',
          kg: whole(scPhys.kg),
        },
        { key: 'salesCommitmentsPaper', label: 'Sales Commitments (Paper)', kg: whole(scPaper.kg) },
        { key: 'longPosition', label: 'Long Position', kg: whole(longNetKg) },
      ],
    },
  };
}

/** One listed line of a drill-down: the line and what it contributes to the figure (signed). */
export interface DrillLine {
  line: RunLine;
  sign: 1 | -1;
  /** kg of metal, with the sign. */
  kg: string;
  /** USD with the sign: quantity × line price, or quantity × the row's unit price on a WAVG row. */
  valueUsd: string;
}

/** The lines behind a row, with their signed contributions. Lines of other parts or metals are left out. */
export function drillLines(
  lines: readonly RunLine[],
  spec: DrillSpec,
  rowUnitPrice?: string
): DrillLine[] {
  const out: DrillLine[] = [];
  for (const line of lines) {
    const matched = spec.parts.find(
      (p) => p.side === line.side && p.kind === line.lineKind && p.bucket === bucketOf(line)
    );
    if (!matched) continue;
    const signed = matched.sign === 1 ? amount(line.quantityKg) : neg(amount(line.quantityKg));
    const price =
      spec.basis === 'unit-price' && rowUnitPrice !== undefined
        ? amount(rowUnitPrice)
        : amount(line.price);
    out.push({
      line,
      sign: matched.sign,
      kg: kgText(signed),
      valueUsd: toDecimalString(mul(signed, price), 8),
    });
  }
  return out;
}

/** Σ of the signed contributions: what the listed lines add up to (kg at 5 decimals, USD at 2). */
export function sumDrill(entries: readonly DrillLine[]): { kg: string; valueUsd: string } {
  let kg = ZERO;
  let value = ZERO;
  for (const e of entries) {
    kg = add(kg, amount(e.kg));
    value = add(value, amount(e.valueUsd));
  }
  return { kg: kgText(kg), valueUsd: usdText(value) };
}
