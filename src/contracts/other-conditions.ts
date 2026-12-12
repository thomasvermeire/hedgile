import { add, amount, sub, type Amount } from '../units/decimal.js';
import type { ChargeDirection } from './charges.js';

/**
 * Other pricing conditions of a contract (browser-safe, exact): lump sums for the WHOLE contract, with
 * no basis (insurance, an inspection fee ...). The sign convention is the charges' one: `amount` is a
 * positive number and `direction` says what it does, 'deduct' (lowers the value, like fixed costs) or
 * 'add' (raises it, like freight reimbursement).
 */
export interface OtherConditionTerms {
  description: string;
  direction: ChargeDirection;
  /** The size of the lump sum, a positive number. */
  amount: string;
}

/** A stored other pricing condition. */
export interface OtherCondition extends OtherConditionTerms {
  /** 1, 2, ... in the order the contract lists them; provenance is `other:<lineNo>`. */
  lineNo: number;
  currency: string;
}

/** The provenance field of a row. */
export const otherConditionField = (lineNo: number): string => `other:${lineNo}`;

/**
 * The net amount DEDUCTED by the other pricing conditions: deducted sizes count positive, added ones
 * negative, so every caller's "value − fixed costs − other" works as for charges. Exact, not rounded.
 */
export function otherConditionsDeducted(
  conditions: readonly Pick<OtherConditionTerms, 'direction' | 'amount'>[] | undefined
): Amount {
  let total = amount('0');
  for (const c of conditions ?? []) {
    const size = amount(c.amount);
    total = c.direction === 'add' ? sub(total, size) : add(total, size);
  }
  return total;
}
