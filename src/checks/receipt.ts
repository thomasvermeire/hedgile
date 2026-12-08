/** Goods receipt against the contract: types and the plain-language explanation (browser-safe). */
import { amount, roundTo, toDecimalString } from '../units/decimal.js';
import { formatDeviation } from './deviation.js';

export interface ReceiptLine {
  /** `product`, or `metal:<symbol>`. */
  key: string;
  label: string;
  /** What the contract (the call-off, for its metals pro rata) expects, kg. */
  expectedKg: string;
  /** What the delivery's lots add up to, kg. */
  receivedKg: string;
  /** Signed deviation in % (5 decimals); null when undefined (expected 0). */
  deviationPct: string | null;
  flagged: boolean;
  /** Why it was flagged, in plain words; set for flagged lines. */
  explanation: string | null;
  /** `rules`: written by Hedgile; `laimon`: written by Laimon. */
  explanationSource: 'rules' | 'laimon' | null;
}

export interface ReceiptCheck {
  deliveryId: string;
  deliveryNumber: string;
  contractId: string;
  /** The threshold in %, as it was when the check ran. */
  thresholdPct: number;
  lines: ReceiptLine[];
  flagged: number;
}

/** A weight as shown: kg rounded to 2 decimals (trailing zeros dropped), thousands separated. */
export function formatKg(text: string): string {
  const [whole = '0', fraction] = toDecimalString(roundTo(amount(text), 2), 2)
    .replace(/0+$/, '')
    .replace(/\.$/, '')
    .split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${grouped}${fraction ? `.${fraction}` : ''}`;
}

const kg = (text: string): string => `${formatKg(text)} kg`;

/** The explanation Hedgile writes itself, used when Laimon is switched off or unavailable. */
export function ruleExplanation(line: ReceiptLine, thresholdPct: number): string {
  const more = line.deviationPct !== null && !line.deviationPct.startsWith('-');
  const direction = line.deviationPct === null ? 'differs from' : more ? 'above' : 'below';
  return (
    `${line.label}: received ${kg(line.receivedKg)} against ${kg(line.expectedKg)} on the contract ` +
    `(${formatDeviation(line.deviationPct)}), ${direction} the contract and beyond the ±${thresholdPct}% threshold.`
  );
}
