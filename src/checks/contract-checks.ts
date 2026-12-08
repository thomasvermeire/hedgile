/** The checks of a contract as the browser needs them (data: contract-checks.server.ts). */
import type { ContractSpecCheck } from './spec.js';

export interface ContractChecks {
  /** The three-way-match tolerance in % (Settings > Parameters), as it was when the checks ran. */
  tolerancePct: number;
  spec: ContractSpecCheck;
}
