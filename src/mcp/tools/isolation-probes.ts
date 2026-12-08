/**
 * One probe per tool: the arguments that would reach another organisation's records if the tool did
 * not stay inside the caller's organisation. `isolation.test.ts` runs every probe as a person of a
 * second organisation against Hedgile's data; a test fails for a tool that has no probe, so a new
 * tool cannot be added without being checked.
 */
export interface HedgileIds {
  contractId: string;
  itemId: string;
  callOffId: string;
  deliveryId: string;
  lotId: string;
  runId: string;
}

export type Probe = Record<string, unknown>;

export function toolProbes(ids: HedgileIds): Record<string, Probe[]> {
  return {
    whoami: [{}],
    get_settings: [{}],
    list_companies: [{}],
    list_materials: [{}],
    list_partners: [{}, { role: 'vendor' }, { search: 'glencore' }],
    get_prices: [
      { date: '2018-12-10', metal: 'Ni' },
      { date: '2018-12-10', referenceId: 'ref_lme_ni_cash' },
      { date: '2018-12-10' },
    ],
    list_contracts: [{}, { side: 'purchase', open: true }, { number: 'P118317' }],
    get_contract: [{ contract: ids.contractId }, { contract: 'PC000001' }, { contract: 'P118317' }],
    search: [{ query: 'P118317' }, { query: 'glencore' }, { query: 'M-0001' }],
    list_process_objects: [
      { kind: 'call_offs' },
      { kind: 'deliveries', contractId: ids.contractId },
      { kind: 'lots' },
      { kind: 'analyses', contractId: ids.contractId },
      { kind: 'invoices' },
    ],
    list_valuation_runs: [{}],
    get_metal_report: [{}, { runId: ids.runId }],
    ...writeProbes(ids),
  };
}

/** Probes of the write tools (they must fail, or write only in the caller's own organisation). */
function writeProbes(_ids: HedgileIds): Record<string, Probe[]> {
  return {};
}
