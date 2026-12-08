/** The checks of a contract as the browser needs them (data: contract-checks.server.ts). */
import type { ReceiptCheck } from './receipt.js';
import type { ContractSpecCheck } from './spec.js';
import type { ThreeWayMatch } from './three-way.js';

export interface ContractChecks {
  /** The three-way-match tolerance in % (Settings > Parameters), as it was when the checks ran. */
  tolerancePct: number;
  /** The goods receipt threshold in % (Settings > Parameters). */
  receiptThresholdPct: number;
  spec: ContractSpecCheck;
  /** One per delivery of the contract. */
  receipts: ReceiptCheck[];
  /** One per invoice of the contract. */
  matches: ThreeWayMatch[];
}
