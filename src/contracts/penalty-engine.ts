/**
 * The impurity penalty engine (story 6b1e8e41; browser-safe, pure, exact decimals). It works on the stored
 * penalty schedule (`penalties.ts`) and the assays of a lot, or of a delivery that has no lots yet.
 *
 * Per row:  max(0, assay − free limit) ÷ step × rate per step
 *   - steps: the exact fraction when the row is pro rata, else whole steps only (floor)
 *   - capped at the row's `cap` (the most per unit of the basis), when it has one
 *   - an element sum (Pb+Zn) compares the sum of the element assays
 *   - assays are stored in % on the dry basis (NDW); the row's unit is reached exactly:
 *     ppm = % × 10,000 and g/dmt = % × 10,000 (1 % of a dry tonne is 10,000 g). An assay stored on the
 *     wet basis (NWW) is first taken to dry: % × NWW ÷ NDW.
 * Rows add up to a total per dmt and a total per wmt (each row says its basis). Amount per row =
 * per-unit penalty × the source's tonnes of that basis (NDW, or NWW for a wmt row), rounded once at
 * the end to 2 decimals half up. A missing assay (or a missing weight for the amount) is null, never 0:
 * the row is not calculable, and so is the stage's total.
 *
 * Rejection limit (story 6b1e8e1a, `rejection.ts`): the penalty does NOT stop at it (it continues at the
 * same rate above it, which is what "accept with extended penalty" means); a row whose content is strictly
 * above its limit is flagged, and the applied stage's flagged rows are the source's rejection warning. The
 * buyer's decision on a lot: reject = the lot carries no penalty and leaves the totals; accept = its applied
 * penalty plus the documented extra costs.
 *
 * Stages: provisional = the source's PA analysis (for a delivery without lots, its declared assays and
 * declared NDW / NWW); final = its FA analysis. The value of a lot or contract deducts the final
 * amount once a final analysis exists, else the provisional one (`applied`).
 */
import {
  add,
  amount,
  div,
  mul,
  roundTo,
  sub,
  toDecimalString,
  type Amount,
} from '../units/decimal';
import type { Penalty, PenaltyRateBasis, PenaltyUnit } from './penalties';
import type { RejectionDecision, RejectionWarning } from './rejection';

export type PenaltyStage = 'provisional' | 'final';

export const penaltyStageLabels: Record<PenaltyStage, string> = {
  provisional: 'Provisional',
  final: 'Final',
};

/** The quality stage code each penalty stage reads (a delivery without lots: its declared assays). */
export const PENALTY_STAGE_CODES: Record<PenaltyStage, string> = { provisional: 'PA', final: 'FA' };

export interface PenaltyAssay {
  element: string;
  percentage: string;
  basis: 'NWW' | 'NDW';
}

/** The analysis a stage reads: its stage code and assays. */
export interface PenaltyAnalysis {
  stageCode: string | null;
  /** The F9 analysis id; null for the declared assays of a delivery. */
  analysisId: string | null;
  assays: PenaltyAssay[];
}

/** What a penalty is worked out for: a lot, or a delivery that has no lots (its declared figures). */
export interface PenaltySource {
  kind: 'lot' | 'delivery';
  id: string;
  number: string;
  contractId: string;
  /** The contract item (its line number) the lot or delivery belongs to. */
  itemLineNo: number | null;
  nwwKg: string | null;
  ndwKg: string | null;
  provisional: PenaltyAnalysis | null;
  final: PenaltyAnalysis | null;
  /** The buyer's reject / accept decision on a lot; null or absent when none (always for a delivery). */
  decision?: RejectionDecision | null;
}

export type NotCalculable = 'missing_assay' | 'missing_weight';

export interface PenaltyLineResult {
  lineNo: number;
  elements: string;
  unit: PenaltyUnit;
  rateBasis: PenaltyRateBasis;
  currency: string;
  /** The content compared, in the row's unit on the dry basis; null when an assay is missing. */
  assay: string | null;
  /** Elements of the row the analysis has no assay for. */
  missing: string[];
  /** Steps charged (exact, 5 decimals shown); null when not calculable. */
  steps: string | null;
  /** Penalty per dmt (or per wmt) of this row, 2 decimals; null when not calculable. */
  perUnit: string | null;
  /** The cap brought the per-unit penalty down. */
  capped: boolean;
  /** perUnit × tonnes, 2 decimals; null when the assay or the weight is missing. */
  amount: string | null;
  notCalculable: NotCalculable | null;
  /** The row's rejection limit (its unit); null when it has none. */
  rejectionLimit: string | null;
  /** The content is strictly above the rejection limit (false without a limit or an assay). */
  aboveRejection: boolean;
}

export interface PenaltyStageResult {
  stage: PenaltyStage;
  /** `no_analysis`: the source has no analysis for this stage yet. */
  status: 'calculated' | 'not_calculable' | 'no_analysis';
  stageCode: string | null;
  lines: PenaltyLineResult[];
  /** Σ per dmt of the dmt rows, 2 decimals; null when a dmt row is not calculable or there is none. */
  perDmt: string | null;
  /** Σ per wmt of the wmt rows, 2 decimals; null when a wmt row is not calculable or there is none. */
  perWmt: string | null;
  /** Σ amounts, 2 decimals; null when any row is not calculable (or no analysis). */
  amount: string | null;
  /** Σ of the rows that could be calculated (what a value deducts while a row is not calculable). */
  knownAmount: string;
}

export interface SourcePenalty {
  kind: PenaltySource['kind'];
  id: string;
  number: string;
  itemLineNo: number | null;
  /** Tonnes the amounts use (NDW and NWW / 1000, 5 decimals); null when unknown. */
  dmt: string | null;
  wmt: string | null;
  provisional: PenaltyStageResult;
  final: PenaltyStageResult;
  /** The stage a value deducts: final once a final analysis exists, else provisional; null with neither. */
  applied: PenaltyStage | null;
  /** The rows of the applied stage above their rejection limit; null when none is. */
  rejectionWarning: RejectionWarning | null;
  /** The buyer's decision (lots only); null when none. */
  decision: RejectionDecision | null;
  /** A rejected lot: no penalty, left out of every total. */
  rejected: boolean;
  /**
   * What the value deducts: the known amount of the applied stage, plus the extra costs of an accepted lot;
   * 0.00 for a rejected lot or with no analysis.
   */
  appliedAmount: string;
}

export interface ContractPenalties {
  contractId: string;
  currency: string;
  sources: SourcePenalty[];
  totals: {
    /** Σ provisional amounts; null when one is not calculable or a source has no provisional analysis. */
    provisional: string | null;
    final: string | null;
    /** Σ applied amounts (what the contract value deducts; extra costs of accepted lots included). */
    applied: string;
  };
  /** Lots and deliveries above a rejection limit without a decision yet. */
  openRejections: number;
}

const ZERO = amount('0');
const TEN_THOUSAND = amount('10000');
const THOUSAND = amount('1000');

const money = (a: Amount): string => toDecimalString(roundTo(a, 2), 2);
const plain = (a: Amount, places = 5): string => {
  const t = toDecimalString(a, places);
  return t.includes('.') ? t.replace(/0+$/, '').replace(/\.$/, '') : t;
};
const known = (v: string | null): Amount | null => (v === null || v === '' ? null : amount(v));

/** Whole steps: floor of a non-negative amount. */
const floor = (a: Amount): Amount => ({ num: a.num / a.den, den: 1n });

/** The content of an assay % (dry) in the row's unit: ppm and g/dmt are % × 10,000. */
export function inPenaltyUnit(pctDry: Amount, unit: PenaltyUnit): Amount {
  return unit === 'pct' ? pctDry : mul(pctDry, TEN_THOUSAND);
}

/** The dry assay % of an element, or null when it is missing (or wet without both weights). */
function dryAssay(
  source: PenaltySource,
  analysis: PenaltyAnalysis,
  element: string
): Amount | null {
  const line = analysis.assays.find((a) => a.element.toLowerCase() === element.toLowerCase());
  if (!line) return null;
  const pct = amount(line.percentage);
  if (line.basis === 'NDW') return pct;
  const nww = known(source.nwwKg);
  const ndw = known(source.ndwKg);
  if (!nww || !ndw || ndw.num === 0n) return null;
  return div(mul(pct, nww), ndw);
}

/** The rows that apply to a source: those of the whole contract and those of its item. */
export function rowsFor(penalties: readonly Penalty[], itemLineNo: number | null): Penalty[] {
  return penalties.filter((p) => p.itemLineNo === null || p.itemLineNo === itemLineNo);
}

interface ExactLine {
  result: PenaltyLineResult;
  perUnit: Amount | null;
  amount: Amount | null;
}

function lineFor(
  row: Penalty,
  source: PenaltySource,
  analysis: PenaltyAnalysis,
  tonnes: { dmt: Amount | null; wmt: Amount | null }
): ExactLine {
  const elements = row.elements.split('+').map((e) => e.trim());
  const missing: string[] = [];
  let sum = ZERO;
  for (const element of elements) {
    const pct = dryAssay(source, analysis, element);
    if (pct === null) missing.push(element);
    else sum = add(sum, pct);
  }
  const rejectionLimit = row.rejectionLimit === '' ? null : row.rejectionLimit;
  const base = {
    lineNo: row.lineNo,
    elements: row.elements,
    unit: row.unit,
    rateBasis: row.rateBasis,
    currency: row.currency,
    missing,
    capped: false,
    rejectionLimit,
    aboveRejection: false,
  };
  if (missing.length > 0) {
    return {
      result: {
        ...base,
        assay: null,
        steps: null,
        perUnit: null,
        amount: null,
        notCalculable: 'missing_assay',
      },
      perUnit: null,
      amount: null,
    };
  }
  const content = inPenaltyUnit(sum, row.unit);
  const aboveRejection = rejectionLimit !== null && sub(content, amount(rejectionLimit)).num > 0n;
  const over = sub(content, amount(row.freeLimit));
  const excess = over.num > 0n ? over : ZERO;
  const exactSteps = div(excess, amount(row.step));
  const steps = row.proRata ? exactSteps : floor(exactSteps);
  let perUnit = mul(steps, amount(row.ratePerStep));
  let capped = false;
  if (row.cap !== null && row.cap !== '') {
    const cap = amount(row.cap);
    if (sub(perUnit, cap).num > 0n) {
      perUnit = cap;
      capped = true;
    }
  }
  const t = row.rateBasis === 'wmt' ? tonnes.wmt : tonnes.dmt;
  const total = t === null ? null : mul(perUnit, t);
  return {
    result: {
      ...base,
      capped,
      aboveRejection,
      assay: plain(content),
      steps: plain(steps),
      perUnit: money(perUnit),
      amount: total === null ? null : money(total),
      notCalculable: total === null ? 'missing_weight' : null,
    },
    perUnit,
    amount: total,
  };
}

/** Σ per unit of the rows of one basis, 2 decimals; null with no row of that basis or one not calculable. */
function basisTotal(lines: readonly ExactLine[], basis: PenaltyRateBasis): string | null {
  const ofBasis = lines.filter((l) => l.result.rateBasis === basis);
  if (ofBasis.length === 0 || ofBasis.some((l) => l.perUnit === null)) return null;
  return money(ofBasis.reduce((s, l) => add(s, l.perUnit ?? ZERO), ZERO));
}

/** One stage of one source: every applicable row, its totals per dmt / wmt and its amount. */
export function stagePenalty(
  stage: PenaltyStage,
  rows: readonly Penalty[],
  source: PenaltySource
): PenaltyStageResult {
  const analysis = source[stage];
  if (!analysis) {
    return {
      stage,
      status: 'no_analysis',
      stageCode: null,
      lines: [],
      perDmt: null,
      perWmt: null,
      amount: null,
      knownAmount: '0.00',
    };
  }
  const tonnes = tonnesOf(source);
  const lines = rows.map((row) => lineFor(row, source, analysis, tonnes));
  const complete = lines.every((l) => l.amount !== null);
  const knownTotal = lines.reduce((s, l) => add(s, l.amount ?? ZERO), ZERO);
  return {
    stage,
    status: lines.every((l) => l.perUnit !== null) ? 'calculated' : 'not_calculable',
    stageCode: analysis.stageCode,
    lines: lines.map((l) => l.result),
    perDmt: basisTotal(lines, 'dmt'),
    perWmt: basisTotal(lines, 'wmt'),
    amount: complete ? money(knownTotal) : null,
    knownAmount: money(knownTotal),
  };
}

function tonnesOf(source: PenaltySource): { dmt: Amount | null; wmt: Amount | null } {
  const ndw = known(source.ndwKg);
  const nww = known(source.nwwKg);
  return {
    dmt: ndw === null ? null : div(ndw, THOUSAND),
    wmt: nww === null ? null : div(nww, THOUSAND),
  };
}

/** Provisional and final penalty of one source side by side, and the stage its value deducts. */
export function sourcePenalty(penalties: readonly Penalty[], source: PenaltySource): SourcePenalty {
  const rows = rowsFor(penalties, source.itemLineNo);
  const provisional = stagePenalty('provisional', rows, source);
  const final = stagePenalty('final', rows, source);
  const applied: PenaltyStage | null = source.final
    ? 'final'
    : source.provisional
      ? 'provisional'
      : null;
  const tonnes = tonnesOf(source);
  const decision = source.kind === 'lot' ? (source.decision ?? null) : null;
  const rejected = decision?.decision === 'reject';
  const stageAmount =
    applied === 'final' ? final.knownAmount : applied ? provisional.knownAmount : '0.00';
  const extra =
    decision?.decision === 'accept' && decision.extraCosts ? amount(decision.extraCosts) : ZERO;
  return {
    kind: source.kind,
    id: source.id,
    number: source.number,
    itemLineNo: source.itemLineNo,
    dmt: tonnes.dmt === null ? null : plain(tonnes.dmt),
    wmt: tonnes.wmt === null ? null : plain(tonnes.wmt),
    provisional,
    final,
    applied,
    rejectionWarning: applied ? warningOf(applied === 'final' ? final : provisional) : null,
    decision,
    rejected,
    appliedAmount: rejected ? '0.00' : money(add(amount(stageAmount), extra)),
  };
}

/** The rows of a stage above their rejection limit, as a warning; null when none is. */
function warningOf(stage: PenaltyStageResult): RejectionWarning | null {
  const lines = stage.lines.filter((l) => l.aboveRejection);
  if (lines.length === 0) return null;
  return {
    stage: stage.stage,
    stageCode: stage.stageCode,
    lines: lines.map((l) => ({
      lineNo: l.lineNo,
      elements: l.elements,
      unit: l.unit,
      assay: l.assay ?? '',
      rejectionLimit: l.rejectionLimit ?? '',
    })),
  };
}

const sumOf = (values: readonly (string | null)[]): string | null =>
  values.some((v) => v === null)
    ? null
    : money(values.reduce<Amount>((s, v) => add(s, amount(v ?? '0')), ZERO));

/**
 * The penalties of a contract: one entry per source (lots, and deliveries without lots), with both
 * stages side by side and the totals. Null when the contract has no penalty schedule.
 */
export function contractPenalties(
  contract: { id: string; currency: string; penalties?: readonly Penalty[] | undefined },
  sources: readonly PenaltySource[]
): ContractPenalties | null {
  const penalties = contract.penalties ?? [];
  if (penalties.length === 0) return null;
  const results = sources.map((s) => sourcePenalty(penalties, s));
  // a rejected lot leaves the totals (it is still listed, with its decision)
  const counted = results.filter((r) => !r.rejected);
  return {
    contractId: contract.id,
    currency: contract.currency,
    sources: results,
    totals: {
      provisional: counted.length === 0 ? null : sumOf(counted.map((r) => r.provisional.amount)),
      final: counted.length === 0 ? null : sumOf(counted.map((r) => r.final.amount)),
      applied: money(counted.reduce((s, r) => add(s, amount(r.appliedAmount)), ZERO)),
    },
    openRejections: results.filter((r) => r.rejectionWarning && !r.decision).length,
  };
}

/** What a recalculation audit row keeps of a result: per source the two stage amounts and the applied one. */
export function penaltySummary(result: ContractPenalties): Record<string, unknown> {
  return {
    currency: result.currency,
    sources: result.sources.map((s) => ({
      kind: s.kind,
      number: s.number,
      provisional: s.provisional.amount,
      final: s.final.amount,
      applied: s.applied,
      appliedAmount: s.appliedAmount,
      // only with a decision, so results recorded before decisions existed compare equal
      ...(s.decision
        ? { decision: s.decision.decision, extraCosts: s.decision.extraCosts ?? null }
        : {}),
    })),
    totals: result.totals,
  };
}

/** Assays of an F9 analysis or of a delivery's declared analysis, as the engine reads them. */
export interface AnalysisLike {
  id?: string | null;
  lotId?: string;
  stageCode: string;
  elements: { element: string; percentage: string; basis: 'NWW' | 'NDW' }[];
}

/**
 * The sources of a contract from what the contract overview already holds (no extra read): every lot
 * with its PA and FA analysis, and every delivery without lots that has declared assays.
 */
export function penaltySourcesOf(o: {
  contract: { id: string; items: { id: string; lineNo: number }[] };
  callOffs: { id: string; itemId: string }[];
  deliveries: {
    id: string;
    number: string;
    callOffId: string;
    declared: {
      nwwKg: string | null;
      ndwKg: string | null;
      stage: { code: string } | null;
      assays: { element: string; percentage: string }[];
    };
  }[];
  lots: {
    id: string;
    number: string;
    deliveryId: string;
    nwwKg: string;
    ndwKg: string;
    rejection?: RejectionDecision | null;
  }[];
  analyses: (AnalysisLike & { id: string; lotId: string })[];
}): PenaltySource[] {
  const lineOf = (deliveryId: string): number | null => {
    const delivery = o.deliveries.find((d) => d.id === deliveryId);
    const callOff = o.callOffs.find((c) => c.id === delivery?.callOffId);
    return o.contract.items.find((i) => i.id === callOff?.itemId)?.lineNo ?? null;
  };
  const stageOf = (lotId: string, code: string): PenaltyAnalysis | null => {
    const a = o.analyses.find((x) => x.lotId === lotId && x.stageCode === code);
    return a ? { stageCode: a.stageCode, analysisId: a.id, assays: a.elements } : null;
  };
  const lots: PenaltySource[] = o.lots.map((lot) => ({
    kind: 'lot',
    id: lot.id,
    number: lot.number,
    contractId: o.contract.id,
    itemLineNo: lineOf(lot.deliveryId),
    nwwKg: lot.nwwKg,
    ndwKg: lot.ndwKg,
    provisional: stageOf(lot.id, PENALTY_STAGE_CODES.provisional),
    final: stageOf(lot.id, PENALTY_STAGE_CODES.final),
    decision: lot.rejection ?? null,
  }));
  const declared: PenaltySource[] = o.deliveries
    .filter((d) => d.declared.assays.length > 0 && !o.lots.some((l) => l.deliveryId === d.id))
    .map((d) => ({
      kind: 'delivery',
      id: d.id,
      number: d.number,
      contractId: o.contract.id,
      itemLineNo: lineOf(d.id),
      nwwKg: d.declared.nwwKg,
      ndwKg: d.declared.ndwKg,
      provisional: {
        stageCode: d.declared.stage?.code ?? null,
        analysisId: null,
        // declared metals are on NDW, H2O on NWW (migration 0036)
        assays: d.declared.assays.map((a) => ({
          element: a.element,
          percentage: a.percentage,
          basis: a.element === 'H2O' ? 'NWW' : 'NDW',
        })),
      },
      final: null,
    }));
  return [...lots, ...declared];
}

/** "3.60" / "Not calculable" for a figure of the engine. */
export function penaltyFigureText(value: string | null, currency?: string): string {
  if (value === null) return 'Not calculable';
  return currency ? `${currency} ${groupThousands(value)}` : groupThousands(value);
}

function groupThousands(value: string): string {
  const [whole = '0', fraction] = value.split('.');
  const negative = whole.startsWith('-');
  const digits = negative ? whole.slice(1) : whole;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${grouped}${fraction === undefined ? '' : `.${fraction}`}`;
}
