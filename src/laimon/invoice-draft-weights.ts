/**
 * The weights and contained metals of an invoice draft (browser-safe, pure). Like the lines of a purchase
 * contract draft (`contract-draft.ts`), the repeatable parts are one text, one line per row, parts
 * separated by `|`:
 *
 *   weightLines:      container type | unit | wet weight      QNVU/RNOU containers | WMT | 1,826.87200
 *   containedMetals:  element | grade % | contained quantity | unit      Ni | 38.70 | 367.63972 | MT
 *
 * Figures are kept as printed text with the thousands separators removed (trailing zeros stay), the unit
 * as printed; nothing is calculated, rounded or converted, and no number becomes a float.
 */

export interface WeightLine {
  containerType: string;
  unit: string;
  wetWeight: string;
}

export interface ContainedMetalLine {
  element: string;
  gradePct: string;
  quantity: string;
  unit: string;
}

export interface WeightParsed<T> {
  lines: T[];
  /** One message per line that cannot be read, naming the line. */
  unreadable: string[];
}

/** The draft fields of this block, in display order, with their labels. */
export const INVOICE_WEIGHT_FIELDS: Record<string, string> = {
  weightLines: 'Weights: container type | unit | wet weight, one per line',
  totalWmt: 'Total wet weight (WMT)',
  moisturePct: 'Moisture (% H2O)',
  dmt: 'Dry weight (DMT)',
  containedMetals: 'Contained metals: element | grade % | contained quantity | unit, one per line',
};

export const INVOICE_WEIGHT_FIELD_NAMES = Object.keys(INVOICE_WEIGHT_FIELDS);

const DECIMAL = /^\d+(\.\d+)?$/;
/** A figure as printed: thousands separators and a trailing % removed, everything else kept. */
export const plainFigure = (text: string): string =>
  text
    .replace(/,(?=\d{3}(\D|$))/g, '')
    .replace(/\s*%$/, '')
    .trim();
const UNIT = /^[A-Za-z]{1,10}$/;
const ELEMENT = /^[A-Z][a-z]?$/;

function splitLines(text: string | null | undefined) {
  return (text ?? '')
    .split('\n')
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((raw, i) => ({ n: i + 1, raw, parts: raw.split('|').map((p) => p.trim()) }));
}

export function parseWeightLines(text: string | null | undefined): WeightParsed<WeightLine> {
  const out: WeightParsed<WeightLine> = { lines: [], unreadable: [] };
  for (const { n, parts, raw } of splitLines(text)) {
    const [containerType = '', unit = '', wet = ''] = parts;
    const problem =
      parts.length !== 3
        ? 'write "container type | unit | wet weight"'
        : !containerType
          ? 'the container type is empty'
          : !UNIT.test(unit)
            ? `unit "${unit}" is not a unit such as WMT`
            : !DECIMAL.test(plainFigure(wet))
              ? `wet weight "${wet}" is not a number`
              : null;
    if (problem) out.unreadable.push(`Weight line ${n} (${raw}): ${problem}`);
    else out.lines.push({ containerType, unit, wetWeight: plainFigure(wet) });
  }
  return out;
}

export function parseContainedMetals(
  text: string | null | undefined
): WeightParsed<ContainedMetalLine> {
  const out: WeightParsed<ContainedMetalLine> = { lines: [], unreadable: [] };
  for (const { n, parts, raw } of splitLines(text)) {
    const [element = '', grade = '', quantity = '', unit = ''] = parts;
    const problem =
      parts.length !== 4
        ? 'write "element | grade % | contained quantity | unit"'
        : !ELEMENT.test(element)
          ? `element "${element}" is not an element symbol such as Ni`
          : !DECIMAL.test(plainFigure(grade))
            ? `grade "${grade}" is not a number`
            : !DECIMAL.test(plainFigure(quantity))
              ? `contained quantity "${quantity}" is not a number`
              : !UNIT.test(unit)
                ? `unit "${unit}" is not a unit such as MT or lb`
                : null;
    if (problem) out.unreadable.push(`Contained metal line ${n} (${raw}): ${problem}`);
    else {
      out.lines.push({
        element,
        gradePct: plainFigure(grade),
        quantity: plainFigure(quantity),
        unit,
      });
    }
  }
  return out;
}

export const formatWeightLines = (lines: readonly WeightLine[]): string =>
  lines.map((l) => [l.containerType, l.unit, l.wetWeight].join(' | ')).join('\n');

export const formatContainedMetals = (lines: readonly ContainedMetalLine[]): string =>
  lines.map((l) => [l.element, l.gradePct, l.quantity, l.unit].join(' | ')).join('\n');

/**
 * What is wrong with the weight fields of an invoice draft, one message each. Lines are checked line by
 * line, plain figures only when they hold a value (null is "the document does not say").
 */
export function invoiceWeightProblems(get: (name: string) => string | null | undefined): string[] {
  const problems: string[] = [];
  const v = (name: string) => get(name)?.trim() || '';
  for (const name of ['totalWmt', 'moisturePct', 'dmt']) {
    const value = v(name);
    if (value && !DECIMAL.test(plainFigure(value))) {
      problems.push(`${name}: "${value}" is not a number`);
    }
  }
  problems.push(
    ...parseWeightLines(get('weightLines')).unreadable.map((m) => `weightLines: ${m}`),
    ...parseContainedMetals(get('containedMetals')).unreadable.map((m) => `containedMetals: ${m}`)
  );
  return problems;
}

/** Reading rules for these fields (appended to the invoice kinds' instructions). */
export const INVOICE_WEIGHT_READING_RULES = [
  'weightLines: one line per container type printed in the weights block, "container type | unit | wet weight", e.g. "QNVU/RNOU containers | WMT | 1826.87200"; keep the unit as printed and the figure exactly as printed (trailing zeros kept), without thousands separators; a container type printed with 0 is still a line.',
  'totalWmt is the total wet weight, moisturePct the moisture as a plain number (48.00, no % sign) and dmt the dry weight, each exactly as printed without thousands separators.',
  'containedMetals: one line per element, "element | grade % | contained quantity | unit", e.g. "Co | 2.50 | 52358.32336 | lb"; the unit is the one printed next to the quantity (MT for nickel, lb for cobalt), never converted.',
].join(' ');
