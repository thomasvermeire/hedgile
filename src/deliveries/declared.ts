/**
 * Declared figures of a delivery (story 6b1e8df8): the wet weight a shipment is declared with (seller
 * declaration, B/L, draft survey or provisional invoice), its declared moisture and provisional assays,
 * and what follows from them the same way as for a lot: DMT = WMT x (1 - H2O %) and the contained metal
 * per element = DMT x assay %. Once the delivery has lots, the outturn compares the declared figures with
 * the sum of the lots. Browser-safe and pure: exact decimals, rounded once at the end (5 decimals).
 */
import { z } from 'zod';
import { deviationText } from '../checks/deviation.js';
import {
  add,
  amount,
  decimalString,
  div,
  mul,
  roundQuantity,
  sub,
  toDecimalString,
  type Amount,
  type RoundingRules,
} from '../units/decimal.js';
import {
  defaultUnitSettings,
  convertWith,
  unitSchema,
  type ConversionTable,
  type Unit,
  type UnitSettings,
} from '../units/units.js';

export const DECLARED_SOURCES = [
  'seller_declaration',
  'bill_of_lading',
  'draft_survey',
  'provisional_invoice',
] as const;
export type DeclaredSource = (typeof DECLARED_SOURCES)[number];

export const DECLARED_SOURCE_LABELS: Record<DeclaredSource, string> = {
  seller_declaration: 'Seller declaration',
  bill_of_lading: 'Bill of lading (B/L)',
  draft_survey: 'Draft survey',
  provisional_invoice: 'Provisional invoice',
};

/** Moisture is declared on its own (`h2oPct`), never as an assay line. */
export const MOISTURE = 'H2O';

/** The default quality stage of the declared analysis: provisional assays. */
export const DECLARED_DEFAULT_STAGE = 'PA';

const blankToNull = (v: unknown) => (v === undefined || v === '' ? null : v);

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(blankToNull, schema.nullable()).optional();

const percentage = decimalString.refine((v) => Number(v) >= 0 && Number(v) <= 100, {
  message: 'Enter a percentage between 0 and 100',
});

export const declaredAssayInput = z.object({
  element: z.string().trim().min(1, 'Enter the element').max(10),
  percentage,
});

/**
 * The declared fields of a delivery, all optional: what is not known stays null. A weight needs its unit;
 * moisture and assays are stored as one analysis of the delivery under a quality stage (PA when none is
 * chosen).
 */
export const declaredFields = {
  declaredQuantity: optional(
    decimalString.refine((v) => /[1-9]/.test(v) && !v.startsWith('-'), {
      message: 'Enter a weight above 0',
    })
  ),
  declaredUnit: optional(unitSchema),
  declaredSource: optional(z.enum(DECLARED_SOURCES)),
  declaredH2oPct: optional(
    decimalString.refine((v) => Number(v) >= 0 && Number(v) < 100, {
      message: 'Enter a percentage from 0 up to 100',
    })
  ),
  declaredStageId: optional(z.string().trim().min(1)),
  declaredAssays: z.array(declaredAssayInput).max(40).optional().default([]),
};

interface DeclaredShape {
  declaredQuantity?: string | null | undefined;
  declaredUnit?: Unit | null | undefined;
  declaredAssays: { element: string; percentage: string }[];
}

/** The cross-field rules of the declared fields (unit with weight, each element once, no H2O assay). */
export function checkDeclared(d: DeclaredShape, ctx: z.RefinementCtx): void {
  if (d.declaredQuantity && !d.declaredUnit) {
    ctx.addIssue({
      code: 'custom',
      path: ['declaredUnit'],
      message: 'Choose the unit of the weight',
    });
  }
  if (!d.declaredQuantity && d.declaredUnit) {
    ctx.addIssue({
      code: 'custom',
      path: ['declaredQuantity'],
      message: 'Enter the declared weight for this unit',
    });
  }
  const symbols = d.declaredAssays.map((a) => a.element.toLowerCase());
  if (new Set(symbols).size !== symbols.length) {
    ctx.addIssue({ code: 'custom', path: ['declaredAssays'], message: 'Each element once' });
  }
  d.declaredAssays.forEach((a, n) => {
    if (a.element.toLowerCase() === MOISTURE.toLowerCase()) {
      ctx.addIssue({
        code: 'custom',
        path: ['declaredAssays', n, 'element'],
        message: 'Enter moisture as the declared H2O %',
      });
    }
  });
  const total = d.declaredAssays.reduce((sum, a) => add(sum, amount(a.percentage)), amount('0'));
  if (sub(total, amount('100')).num > 0n) {
    ctx.addIssue({
      code: 'custom',
      path: ['declaredAssays'],
      message: 'The assays add up to more than 100% of the dry weight',
    });
  }
}

/** The declared fields on their own (`PUT /api/deliveries/:id/declared`). */
export const declaredInput = z.object(declaredFields).superRefine(checkDeclared);
export type DeclaredInput = z.input<typeof declaredInput>;
export type ParsedDeclaredInput = z.output<typeof declaredInput>;

/** One declared assay with its contained metal; `kg` and `quantity` are null while DMT is not known. */
export interface DeclaredAssay {
  element: string;
  percentage: string;
  /** Contained metal in kg (stored, 5 decimals). */
  kg: string | null;
  /** Contained metal in `unit`, worked out from the declared inputs and rounded once. */
  quantity: string | null;
  /** The unit of the element's price reference on the contract (e.g. Ni mt, Co lb), else mt. */
  unit: Unit;
}

/** What a delivery is declared with. Every unknown figure is null, never 0. */
export interface DeclaredFigures {
  quantity: string | null;
  unit: Unit | null;
  source: DeclaredSource | null;
  h2oPct: string | null;
  /** The quality stage of the declared analysis (PA by default); null when nothing was assayed. */
  stage: { id: string; code: string; name: string } | null;
  /** The declared wet weight in kg. */
  nwwKg: string | null;
  /** NWW x (1 - H2O %) in kg; null while H2O % is not known. */
  ndwKg: string | null;
  /** WMT and DMT in the declared unit (DMT rounded once from the inputs). */
  wmt: string | null;
  dmt: string | null;
  assays: DeclaredAssay[];
}

export const NO_DECLARED_FIGURES: DeclaredFigures = {
  quantity: null,
  unit: null,
  source: null,
  h2oPct: null,
  stage: null,
  nwwKg: null,
  ndwKg: null,
  wmt: null,
  dmt: null,
  assays: [],
};

const HUNDRED = amount('100');
const round = (a: Amount, rounding: RoundingRules) =>
  toDecimalString(roundQuantity(a, rounding), rounding.quantityDecimals);

/** Exact NWW and NDW in kg of a declaration; NDW is null without moisture. */
function exactWeights(
  input: { quantity: string | null; unit: Unit | null; h2oPct: string | null },
  table: ConversionTable
): { nww: Amount | null; ndw: Amount | null } {
  if (!input.quantity || !input.unit) return { nww: null, ndw: null };
  const nww = convertWith(table, amount(input.quantity), input.unit, 'kg');
  if (input.h2oPct === null) return { nww, ndw: null };
  return { nww, ndw: mul(nww, div(sub(HUNDRED, amount(input.h2oPct)), HUNDRED)) };
}

/**
 * The calculated figures of a declaration: NWW and NDW in kg, DMT in the declared unit, and per element
 * the contained metal in kg and in the element's display unit. Every figure is worked out from the
 * declared inputs and rounded once (the Co lb figure is NOT the rounded kg converted again).
 */
export function calculateDeclared(
  input: {
    quantity: string | null;
    unit: Unit | null;
    h2oPct: string | null;
    assays: { element: string; percentage: string }[];
  },
  displayUnits: Readonly<Record<string, Unit>> = {},
  settings: UnitSettings = defaultUnitSettings
): Pick<DeclaredFigures, 'nwwKg' | 'ndwKg' | 'wmt' | 'dmt' | 'assays'> {
  const { table, rounding } = settings;
  const { nww, ndw } = exactWeights(input, table);
  const inUnit = (kg: Amount, unit: Unit) => convertWith(table, kg, 'kg', unit);
  return {
    nwwKg: nww ? round(nww, rounding) : null,
    ndwKg: ndw ? round(ndw, rounding) : null,
    wmt: nww && input.unit ? round(inUnit(nww, input.unit), rounding) : null,
    dmt: ndw && input.unit ? round(inUnit(ndw, input.unit), rounding) : null,
    assays: input.assays.map((a) => {
      const unit = displayUnits[a.element] ?? 'mt';
      const kg = ndw ? mul(ndw, div(amount(a.percentage), HUNDRED)) : null;
      return {
        element: a.element,
        percentage: a.percentage,
        kg: kg ? round(kg, rounding) : null,
        quantity: kg ? round(inUnit(kg, unit), rounding) : null,
        unit,
      };
    }),
  };
}

/** The lots' side of the outturn: what the lots of the delivery add up to, in kg. */
export interface LotTotals {
  lots: number;
  nwwKg: string;
  ndwKg: string;
  elements: { element: string; kg: string }[];
}

/** One line of the outturn: declared against the sum of the lots, the difference absolute and in %. */
export interface OutturnRow {
  key: string;
  label: string;
  unit: Unit;
  declared: string | null;
  lots: string;
  /** Lots - declared; null when the declared figure is not known. */
  difference: string | null;
  /** (lots - declared) / declared x 100; null when not known or declared is 0. */
  differencePct: string | null;
}

/**
 * Declared vs the sum of the lots for WMT, DMT and every element either side has, once the delivery has
 * lots (null before: there is nothing to compare). WMT and DMT are in the declared unit (mt when none),
 * each element in its display unit; the declared side comes from the declared inputs, exact, and every
 * figure is rounded once.
 */
export function outturn(
  declared: Pick<DeclaredFigures, 'quantity' | 'unit' | 'h2oPct' | 'assays'>,
  totals: LotTotals,
  displayUnits: Readonly<Record<string, Unit>> = {},
  settings: UnitSettings = defaultUnitSettings
): OutturnRow[] | null {
  if (totals.lots === 0) return null;
  const { table, rounding } = settings;
  const { nww, ndw } = exactWeights(declared, table);
  const weightUnit: Unit = declared.unit ?? 'mt';
  const row = (
    key: string,
    label: string,
    unit: Unit,
    declaredKg: Amount | null,
    lotsKg: Amount
  ): OutturnRow => {
    const d = declaredKg ? convertWith(table, declaredKg, 'kg', unit) : null;
    const l = convertWith(table, lotsKg, 'kg', unit);
    return {
      key,
      label,
      unit,
      declared: d ? round(d, rounding) : null,
      lots: round(l, rounding),
      difference: d ? round(sub(l, d), rounding) : null,
      differencePct: d && d.num !== 0n ? deviationText(d, l) : null,
    };
  };
  const declaredAssays = new Map(declared.assays.map((a) => [a.element, a.percentage]));
  const symbols = [
    ...declared.assays.map((a) => a.element),
    ...totals.elements.map((e) => e.element).filter((e) => !declaredAssays.has(e)),
  ];
  return [
    row('wmt', 'WMT', weightUnit, nww, amount(totals.nwwKg)),
    row('dmt', 'DMT', weightUnit, ndw, amount(totals.ndwKg)),
    ...symbols.map((element) => {
      const pct = declaredAssays.get(element);
      const lotKg = totals.elements.find((e) => e.element === element)?.kg ?? '0';
      return row(
        `kg:${element}`,
        element,
        declared.assays.find((a) => a.element === element)?.unit ?? displayUnits[element] ?? 'mt',
        ndw && pct !== undefined ? mul(ndw, div(amount(pct), HUNDRED)) : null,
        amount(lotKg)
      );
    }),
  ];
}
