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
  /** An uploaded, unread document of Hedgile. */
  documentId: string;
  /** A reading rule of Hedgile. */
  ruleId: string;
}

export type Probe = Record<string, unknown>;

export function toolProbes(ids: HedgileIds): Record<string, Probe[]> {
  return {
    whoami: [{}],
    get_help: [{}, { topic: 'claude' }],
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
    list_document_kinds: [{}],
    list_reading_rules: [
      {},
      { kind: 'purchase_contract' },
      { vendorId: 'bp_glencore', includeOff: true },
    ],
    list_documents: [{}],
    get_document: [{ documentId: ids.documentId }],
    ...writeProbes(ids),
  };
}

/** Probes of the write tools: against Hedgile's ids they must fail; with own data they write in the caller's own organisation. */
function writeProbes(ids: HedgileIds): Record<string, Probe[]> {
  const draftFields = Object.fromEntries(
    [
      'invoiceNumber',
      'invoiceDate',
      'seller',
      'sellerReference',
      'contractNumber',
      'currency',
      'totalAmount',
      'advancePercent',
      'amountDue',
    ].map((name) => [name, { value: null, confidence: 0, evidence: null }])
  );
  return {
    create_partner: [{ role: 'vendor', partner: { name: 'Rival Vendor' } }],
    update_partner: [{ partnerId: 'bp_glencore', partner: { name: 'Hijacked' } }],
    create_material: [{ material: { code: 'R-1', name: 'Rival material', metal: 'Nickel' } }],
    update_material: [
      {
        materialId: 'mat_m0001',
        material: { code: 'M-0001', name: 'Hijacked', metal: 'Nickel' },
      },
    ],
    create_company: [{ company: { name: 'Rival Ltd', country: 'NL' } }],
    update_company: [
      { companyId: 'co_hedgile_limited', company: { name: 'Hijacked', country: 'HK' } },
    ],
    add_price: [{ referenceId: 'ref_lme_ni_cash', date: '2019-01-02', value: '11000' }],
    create_contract: [
      {
        contract: {
          direction: 'purchase',
          partnerId: 'bp_glencore',
          startDate: '2019-01-01',
          endDate: '2019-12-31',
          currency: 'USD',
          items: [{ materialId: 'mat_m0001', quantity: '10', unit: 'mt' }],
        },
      },
    ],
    create_call_off: [
      {
        callOff: {
          contractId: ids.contractId,
          itemId: ids.itemId,
          quantity: '1',
          unit: 'mt',
          callOffDate: '2019-01-02',
        },
      },
    ],
    create_delivery: [{ delivery: { callOffId: ids.callOffId, deliveryDate: '2019-01-02' } }],
    create_lot: [
      {
        lot: {
          deliveryId: ids.deliveryId,
          nww: '1000',
          h2oPct: '10',
          deliveryDate: '2019-01-02',
          storageLocationId: 'sloc_hedgile_hk_main',
          elements: [{ element: 'Ni', percentage: '40' }],
        },
      },
    ],
    create_analysis: [
      {
        analysis: {
          lotId: ids.lotId,
          stageId: 'qs_fa',
          analysisDate: '2019-01-02',
          elements: [{ element: 'Ni', percentage: '40', basis: 'NDW' }],
        },
      },
    ],
    start_valuation_run: [
      { runDate: '2019-01-02', scope: { contractId: ids.contractId } },
      { runDate: '2019-01-02', scope: { companyId: 'co_hedgile_limited' } },
    ],
    create_document_draft: [
      {
        kind: 'proforma_invoice',
        documentId: ids.documentId,
        fields: draftFields,
      },
      {
        kind: 'proforma_invoice',
        fileName: 'rival.pdf',
        fields: draftFields,
      },
    ],
    set_parameter: [{ key: 'three_way_match_tolerance_pct', value: 1 }],
    add_reading_rule: [
      { kind: 'purchase_contract', instruction: 'Rival rule', vendorId: 'bp_glencore' },
      { kind: 'purchase_contract', instruction: 'Rival rule', sourceDraftId: ids.documentId },
    ],
    update_reading_rule: [{ ruleId: ids.ruleId, instruction: 'Hijacked', active: false }],
  };
}
