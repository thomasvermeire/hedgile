/**
 * "A user of another organisation sees no Hedgile data": every tenant-scoped
 * read and write, tried from a second organisation against Hedgile's records.
 */
import { readContractPenalties } from '../contracts/penalty-engine.server';
import {
  getLotPenalty,
  recordRejectionDecision,
  RejectionInputError,
} from '../contracts/rejection.server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { syncAutomaticCallOffs } from '../deliveries/auto-call-off.server';
import { allTools } from '../mcp/tools/index';
import { toolProbes } from '../mcp/tools/isolation-probes';
import {
  activateMetal,
  activateMetals,
  addPeriod,
  listBookMetals,
  setBaseUnits,
  updatePeriod,
} from '../books/books.server';
import {
  createPartner,
  getPartner,
  listPartners,
  partnerInput,
  pickPartner,
  updatePartner,
} from '../partners/partners.server';
import { getAttachment, listAttachments } from '../master-data/attachments.server';
import { baselineBefore } from '../prices/outliers.server';
import { acceptPrice, correctPrice, explainFlaggedPrice } from '../prices/review.server';
import { getWaterfall, listSnapshots, recordSnapshot } from '../snapshots/snapshots.server';
import {
  createCompany,
  getCompany,
  listCompanies,
  listCompanyRows,
  updateCompany,
  companyInput,
} from '../master-data/companies.server';
import {
  createPlant,
  createStorageLocation,
  getPlant,
  getStorageLocation,
  listPlants,
  listStorageLocationOptions,
  updatePlant,
  updateStorageLocation,
} from '../master-data/plants.server';
import {
  createMaterial,
  getMaterial,
  listMaterials,
  listMaterialRows,
  materialInput,
  updateMaterial,
  defaultQualityFromTypicalAnalysis,
  listTypicalAnalyses,
} from '../master-data/materials.server';
import {
  addReference,
  createMetal,
  deleteMetal,
  getMetal,
  getMetalReference,
  listMetals,
  metalInput,
  metalUsage,
  referenceInput,
  renameMetal,
  updateReference,
} from '../markets/markets.server';
import {
  addHoliday,
  getCalendar,
  holidayInput,
  listCalendarChanges,
  listCalendars,
  removeHoliday,
  setWeekdays,
  weekdaysInput,
} from '../calendars/calendars.server';
import {
  addUnit,
  getRoundingRules,
  getUnitSettings,
  listUnitChanges,
  listUnits,
  saveConversions,
  saveRounding,
} from '../units/settings.server';
import { getReference, listActiveReferences } from '../master-data/references.server';
import { getCurrencies, setReportingCurrency } from '../currencies/currencies.server';
import { getParameter, parameterHistory, setParameter } from '../parameters/parameters.server';
import { getTestMode, setTestMode } from '../posting/test-mode.server';
import { changeRole, inviteMember, listMembers } from '../settings/members.server';
import {
  acceptReadingFields,
  editDraftFields,
  getComparison,
  listReadings,
  ReadingError,
} from '../laimon/readings.server';
import {
  claimDraft,
  DraftClosedError,
  getDraft,
  getDocumentStatus,
  discardDraft,
  listDraftedDocuments,
  readDraftFile,
} from '../laimon/drafts.server';
import { ruleOffersFor } from '../reading-rules/offers.server';
import {
  activeRulesOfKind,
  addReadingRule,
  getReadingRule,
  listReadingRules,
  rulesById,
  updateReadingRule,
} from '../reading-rules/rules.server';
import { confirmProvisionalInvoiceDraft } from '../laimon/confirm-invoice.server';
import { matchPartner } from '../laimon/partner-match.server';
import { fixtureResponse } from '../laimon/specimens';
import {
  attachDraftPdfToContract,
  generateSalesContractPdf,
} from '../sales-drafts/contract-pdf.server';
import { S118360_ESSENTIALS, S118360_POSTING_DATE } from '../sales-drafts/s118360.fixture';
import {
  createSalesDraft,
  discardSalesDraft,
  editClauses,
  getSalesDraft,
  listSalesDrafts,
  sendChatMessage,
  setDraftCustomer,
  updateDraftHeader,
} from '../sales-drafts/sales-drafts.server';
import {
  activeQualityStages,
  addQualityStage,
  getQualityStage,
  listQualityStages,
  newStageInput,
  setQualityStageActive,
  stageInput,
  updateQualityStage,
} from '../quality/stages.server';
import { buildDownload, uploadPrices } from '../prices/upload.server';
import { addManualPrice, getPricePage, nextOpenDate, priceOn } from '../prices/prices.server';
import { getProvenance, provenanceStatement } from '../provenance/provenance.server';
import {
  ContractInputError,
  createContract,
  getContract,
  listContractItems,
  listContracts,
  listOtherConditions,
  listPenalties,
  listPricingConditions,
  listPricingLines,
  recordContractEvent,
  updateContract,
} from '../contracts/contracts.server';
import { sampleContract } from '../contracts/test-support';
import {
  listContractsOfMaterial,
  listContractsOfPartner,
} from '../master-data/related-contracts.server';
import { attachDocument, DocumentInputError, listDocuments } from '../contracts/documents.server';
import {
  createInvoice,
  getInvoice,
  InvoiceInputError,
  listContractInvoices,
  listInvoices,
} from '../invoices/invoices.server';
import { getInvoiceReconciliation, listPurchaseInvoiceRows } from '../invoices/reconcile.server';
import { invoiceTermsMatch } from '../checks/terms-match.server';
import {
  createAnalysis,
  createCertificate,
  createInspectionLot,
  getActiveQuality,
  getAnalysis,
  getCertificate,
  getInspectionLot,
  listAnalyses,
  listCertificates,
  listInspectionLots,
  QualityInputError,
} from '../quality/analysis.server';
import {
  createCallOff,
  createDelivery,
  createLot,
  DeliveryInputError,
  getCallOff,
  getContractTotals,
  getDelivery,
  getDeliveryTotals,
  getLot,
  listCallOffs,
  listDeliveries,
  updateDeliveryDeclared,
  updateDeliveryReferences,
  listLots,
  updateLot,
} from '../deliveries/deliveries.server';
import {
  listOpenContracts,
  listOpenDeliveries,
  listOpenProvisionalInvoices,
  proposeLinks,
} from '../linking/linking.server';
import {
  findInspectionLot,
  linkCertificate,
  registerCertificate,
} from '../quality/certificate-intake.server';
import { getContractOverview } from '../contracts/overview.server';
import {
  generatePricingLines,
  getMetalPricingLine,
  hedgingLinesFor,
  listMetalPricingLines,
  refreshPrices,
} from '../hedging/hedging.server';
import { getPricingLineWithLines, listHedgingLineRows } from '../hedging/overview.server';
import { syncHedgingLines } from '../hedging/contract-sync.server';
import { listContractChanges } from '../contracts/changes.server';
import { compareValuationRuns } from '../valuation/compare.server';
import { drillDown, getMetalReports } from '../valuation/report.server';
import {
  getRun,
  getRunLines,
  getRunPenalties,
  getRunMetals,
  listRuns,
  processRun,
  RunInputError,
  RunNotFoundError,
  startRun,
} from '../valuation/runs.server';
import { threeWayMatch } from '../checks/three-way.server';
import { getTwoStepMatch } from '../checks/two-step.server';
import { checkReceipt } from '../checks/receipt.server';
import { getContractChecks } from '../checks/contract-checks.server';
import { checkContractSpec } from '../checks/spec.server';
import {
  bookBuild,
  getBuild,
  listBuilds,
  strategicBuildUp,
  updateBuildMemo,
} from '../strategic/build.server';
import { draftMemo, getPipeline } from '../strategic/memo.server';
import { listEligibleLots, StrategicInputError } from '../strategic/eligible.server';
import { makeLot } from '../strategic/test-support';
import { getHomeSummary } from '../home/home.server';
import { listAccess, revokeInvitation, setDisabled } from '../access/access.server';
import { listRecentChanges } from '../access/changes.server';
import { sql } from '../db/client';
import { NotDemoOrganisationError, resetDemoData } from '../demo/reset.server';
import { createTestDb, runSqlFile, type TestDb } from '../test/db';
import { createTestR2 } from '../test/r2';
import { seedOrgWithUser } from '../test/context';
import type { Tenant } from './tenant';

function tenant(db: TestDb, organisationId: string, userId: string): Tenant {
  return {
    db,
    organisationId,
    organisationName: organisationId,
    userId,
    email: `${userId}@x.test`,
    userName: null,
    role: 'admin',
  };
}

describe('AC6 organisation isolation', () => {
  let db: TestDb;
  let hedgile: Tenant;
  let other: Tenant;

  afterEach(async () => {
    await db.close();
  });

  beforeEach(async () => {
    db = await createTestDb();
    await seedOrgWithUser(db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_h',
      email: 'h@x.test',
      role: 'admin',
    });
    await seedOrgWithUser(db, {
      orgId: 'org_rival',
      orgName: 'Rival',
      userId: 'u_r',
      email: 'r@x.test',
      role: 'admin',
    });
    await runSqlFile(db, 'db/reset-demo.sql');
    hedgile = tenant(db, 'org_hedgile', 'u_h');
    other = tenant(db, 'org_rival', 'u_r');
    await db.batch([
      sql(
        "INSERT INTO attachments (id, organisation_id, object_type, object_id, r2_key, filename, content_type, size) VALUES ('att_h', 'org_hedgile', 'company', 'co_hedgile_limited', 'k', 'a.pdf', 'application/pdf', 1)"
      ),
      sql(
        "INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date) VALUES ('prc_h', 'org_hedgile', 'ref_lme_ni_cash', '2019-01-02', 11.5, 'manual', '2026-12-08')"
      ),
      sql(
        "INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, r2_key, filename, content_type, size, fields) VALUES ('drf_h', 'org_hedgile', 'u_h', 'company', 'draft', 'k2', 'b.pdf', 'application/pdf', 1, '{}')"
      ),
      sql(
        "INSERT INTO draft_readings (id, organisation_id, draft_id, version, source, user_id, kind, fields, previous_fields) VALUES ('drr_h1', 'org_hedgile', 'drf_h', 1, 'claude', 'u_h', 'company', '{}', NULL), ('drr_h2', 'org_hedgile', 'drf_h', 2, 'claude', 'u_h', 'company', '{\"name\":{\"value\":\"New\",\"confidence\":1,\"evidence\":null}}', '{\"name\":{\"value\":\"Old\",\"confidence\":1,\"evidence\":null,\"edited\":true}}')"
      ),
      provenanceStatement(hedgile, {
        objectType: 'line',
        objectId: 'l1',
        field: 'amount',
        value: 61500,
        trigger: 'quantity',
        mode: 'automatic',
        formula: 'price × quantity',
        inputs: [
          { name: 'price', value: 12300 },
          { name: 'quantity', value: 5 },
        ],
      }),
    ]);
  });

  it('AC6 Hedgile sees its own data', async () => {
    expect((await listCompanies(hedgile)).map((c) => c.name)).toEqual(['Hedgile Limited']);
    expect(await listMaterials(hedgile)).toHaveLength(3);
    expect(await listMaterialRows(hedgile)).toHaveLength(3);
    expect((await listCompanyRows(hedgile)).map((c) => c.name)).toEqual(['Hedgile Limited']);
    expect(await listActiveReferences(hedgile)).toHaveLength(2);
    expect((await listBookMetals(hedgile)).map((m) => m.symbol)).toEqual(['Co', 'Ni']);
    expect(await getAttachment(hedgile, 'att_h')).not.toBeNull();
    expect(await getDraft(hedgile, 'drf_h')).not.toBeNull();
    expect((await getProvenance(hedgile, 'line', 'l1', 'amount'))?.latest.value).toBe('61500');
    expect((await getPricePage(hedgile, 'ref_lme_ni_cash'))?.prices.map((p) => p.date)).toContain(
      '2019-01-02'
    );
    expect(await priceOn(hedgile, 'ref_lme_ni_cash', '2019-01-03')).toMatchObject({
      status: 'LAST_KNOWN',
      date: '2019-01-02',
    });
  });

  it('AC6 another organisation lists none of it', async () => {
    expect(await listCompanies(other)).toEqual([]);
    expect(await listMaterials(other)).toEqual([]);
    expect(await listCompanyRows(other)).toEqual([]);
    expect(await listMaterialRows(other)).toEqual([]);
    expect(await listPlants(other)).toEqual([]);
    expect(await listPlants(other, 'co_hedgile_limited')).toEqual([]);
    expect(await listStorageLocationOptions(other)).toEqual([]);
    expect(await listActiveReferences(other)).toEqual([]);
    expect(await listBookMetals(other)).toEqual([]);
    expect(await listAttachments(other, 'company')).toEqual([]);
    expect((await listMembers(other)).map((m) => m.email)).toEqual(['r@x.test']);
  });

  it('AC6 another organisation cannot open it by id', async () => {
    expect(await getCompany(other, 'co_hedgile_limited')).toBeNull();
    expect(await getMaterial(other, 'mat_ni_cathode')).toBeNull();
    expect(await getPlant(other, 'plt_hedgile_hk')).toBeNull();
    expect(await getStorageLocation(other, 'sloc_hedgile_hk_main')).toBeNull();
    expect(await getReference(other, 'ref_lme_ni_cash')).toBeNull();
    expect(await getAttachment(other, 'att_h')).toBeNull();
    expect(await getDraft(other, 'drf_h')).toBeNull();
    expect(await getProvenance(other, 'line', 'l1', 'amount')).toBeNull();
    expect(await getPricePage(other, 'ref_lme_ni_cash')).toBeNull();
    expect(await priceOn(other, 'ref_lme_ni_cash', '2018-12-31')).toBeNull();
    expect(await nextOpenDate(other, 'ref_lme_ni_cash')).toBeNull();
  });

  it('AC6 another organisation cannot change it', async () => {
    expect(
      await updateCompany(other, 'co_hedgile_limited', companyInput.parse({ name: 'Taken' }))
    ).toBe(false);
    expect(
      await updateMaterial(
        other,
        'mat_ni_cathode',
        materialInput.parse({ code: 'X', name: 'Taken', metal: 'Zinc' })
      )
    ).toBe(false);
    expect(await updatePlant(other, 'plt_hedgile_hk', { code: 'X', description: 'Taken' })).toBe(
      false
    );
    expect(
      await updateStorageLocation(other, 'sloc_hedgile_hk_main', {
        code: 'X',
        description: 'Taken',
      })
    ).toBe(false);
    expect(
      await createPlant(other, { companyId: 'co_hedgile_limited', code: 'X', description: 'Taken' })
    ).toBeNull();
    expect(
      await createStorageLocation(other, 'plt_hedgile_hk', { code: 'X', description: 'Taken' })
    ).toBeNull();
    expect((await getPlant(hedgile, 'plt_hedgile_hk'))?.description).toBe(
      'Hong Kong trading plant'
    );
    expect(await changeRole(other, 'mem_u_h', 'user')).toBe(false);
    expect(await discardDraft(other, createTestR2(), 'drf_h')).toBe(false);
    await expect(claimDraft(other, 'drf_h', ['company'])).rejects.toBeInstanceOf(DraftClosedError);
    expect((await getCompany(hedgile, 'co_hedgile_limited'))?.name).toBe('Hedgile Limited');
    expect((await getMaterial(hedgile, 'mat_ni_cathode'))?.name).toBe('Nickel cathodes');
    expect((await getDraft(hedgile, 'drf_h'))?.status).toBe('draft');
  });

  it('another organisation cannot view the stored PDF of a Hedgile draft', async () => {
    const bucket = createTestR2();
    await bucket.put('org_hedgile/drafts/drf_h/f-h.pdf', '%PDF-1.7 hedgile');
    await db.execute(
      `UPDATE extraction_drafts SET r2_key = 'org_hedgile/drafts/drf_h/f-h.pdf' WHERE id = 'drf_h'`
    );
    expect(await readDraftFile(hedgile, bucket, 'drf_h')).not.toBeNull();
    expect(await readDraftFile(other, bucket, 'drf_h')).toBeNull();
  });

  it('another organisation cannot see, edit or accept the readings of a Hedgile draft', async () => {
    expect((await listReadings(hedgile, 'drf_h')).map((r) => r.version)).toEqual([1, 2]);
    expect((await getComparison(hedgile, 'drf_h'))?.changes).toHaveLength(1);
    expect(await listReadings(other, 'drf_h')).toEqual([]);
    expect(await getComparison(other, 'drf_h')).toBeNull();
    expect((await getDocumentStatus(hedgile, 'drf_h'))?.readingVersion).toBe(2);
    expect(await getDocumentStatus(other, 'drf_h')).toBeNull();
    expect((await listDraftedDocuments(hedgile)).map((d) => d.id)).toEqual(['drf_h']);
    expect(await listDraftedDocuments(other)).toEqual([]);
    await expect(acceptReadingFields(other, 'drf_h', 'all')).rejects.toBeInstanceOf(ReadingError);
    await expect(editDraftFields(other, 'drf_h', { name: 'X' })).rejects.toBeInstanceOf(
      ReadingError
    );
    expect((await listReadings(hedgile, 'drf_h')).length).toBe(2);
    expect((await getDraft(hedgile, 'drf_h'))?.fields).toEqual({});
  });

  it('another organisation cannot see, use, edit or teach from the reading rules of Hedgile', async () => {
    await db.exec(
      "INSERT INTO reading_rules (id, organisation_id, kind, instruction, created_by, source_draft_id) VALUES ('rul_h', 'org_hedgile', 'purchase_contract', 'Hedgile secret rule', 'u_h', 'drf_h')"
    );
    await db.exec(
      'UPDATE extraction_drafts SET fields = \'{"name":{"value":"Mine","confidence":1,"evidence":null,"edited":true}}\' WHERE id = \'drf_h\''
    );
    expect((await listReadingRules(hedgile)).map((r) => r.id)).toEqual(['rul_h']);
    expect(await listReadingRules(other)).toEqual([]);
    expect(await activeRulesOfKind(other, 'purchase_contract')).toEqual([]);
    expect(await getReadingRule(other, 'rul_h')).toBeNull();
    expect(await rulesById(other, ['rul_h'])).toEqual({});
    expect(await updateReadingRule(other, 'rul_h', { active: false })).toBeNull();
    expect((await getReadingRule(hedgile, 'rul_h'))?.active).toBe(true);
    // the hand edits of Hedgile's draft are offered to Hedgile only (a company draft has no rules at all)
    expect(await ruleOffersFor(other, 'drf_h')).toEqual([]);
    // a draft or vendor of Hedgile is no source or scope for another organisation's rule
    await expect(
      addReadingRule(other, {
        kind: 'company',
        instruction: 'Teach from a foreign draft',
        example: null,
        partnerId: null,
        sourceDraftId: 'drf_h',
      })
    ).rejects.toThrow();
    await expect(
      addReadingRule(other, {
        kind: 'purchase_contract',
        instruction: 'Scope to a foreign vendor',
        example: null,
        partnerId: 'bp_glencore',
        sourceDraftId: null,
      })
    ).rejects.toThrow(/vendors/);
    expect(await listReadingRules(hedgile)).toHaveLength(1);
  });

  it('AC6 another organisation cannot enter a price on a Hedgile reference', async () => {
    expect(
      await addManualPrice(other, 'ref_lme_ni_cash', { date: '2019-01-03', value: '11500.25' })
    ).toBeNull();
    expect((await getPricePage(hedgile, 'ref_lme_ni_cash'))?.prices.map((p) => p.date)).toContain(
      '2019-01-02'
    );
    expect(await getPricePage(other, 'ref_lme_ni_cash')).toBeNull();
  });

  it('AC6 another organisation cannot upload or download prices of a Hedgile reference', async () => {
    const before = (await getPricePage(hedgile, 'ref_lme_ni_cash'))?.prices.length;
    expect(await buildDownload(other, 'ref_lme_ni_cash')).toBeNull();
    const csv = 'Date,LME Nickel Cash Settlement (USD/t)\n2019-01-03,11500\n';
    const bytes = new TextEncoder().encode(csv).buffer as ArrayBuffer;
    const upload = (t: Tenant, referenceId: string | null) =>
      uploadPrices(t, createTestR2(), {
        fileName: 'q.csv',
        contentType: 'text/csv',
        bytes,
        referenceId,
      });
    expect(await upload(other, 'ref_lme_ni_cash')).toBeNull();
    // Without a reference the file's columns are matched among the caller's own references: none.
    await expect(upload(other, null)).rejects.toThrow('No column of the file matches');
    expect((await buildDownload(other, null))?.text).toBe('Date\r\n');
    expect((await getPricePage(hedgile, 'ref_lme_ni_cash'))?.prices.length).toBe(before);
  });

  it('AC6 another organisation cannot read the typical analysis of a material', async () => {
    const id = 'mat_m0001';
    expect((await getMaterial(hedgile, id))?.typicalAnalysis).toHaveLength(3);
    expect(await getMaterial(other, id)).toBeNull();
    expect(await defaultQualityFromTypicalAnalysis(other, id)).toBeNull();
    expect(await listTypicalAnalyses(other)).toEqual({});
    expect(Object.keys(await listTypicalAnalyses(hedgile))).toEqual([id]);
    expect(
      await updateMaterial(
        other,
        id,
        materialInput.parse({ code: 'M-0001', name: 'Taken', metal: 'Nickel' })
      )
    ).toBe(false);
    expect((await getMaterial(hedgile, id))?.typicalAnalysis).toHaveLength(3);
  });

  it('AC6 another organisation cannot read, pick or change Hedgile vendors and customers', async () => {
    expect(await listPartners(hedgile)).toHaveLength(2);
    expect(await listPartners(other)).toEqual([]);
    expect(await listPartners(other, { role: 'vendor' })).toEqual([]);
    expect(await getPartner(other, 'bp_glencore')).toBeNull();
    expect(await pickPartner(other, 'bp_glencore', 'vendor')).toBeNull();
    expect(await updatePartner(other, 'bp_glencore', partnerInput.parse({ name: 'Taken' }))).toBe(
      false
    );
    expect((await getPartner(hedgile, 'bp_glencore'))?.name).toBe('Glencore International AG');
    const id = await createPartner(other, 'vendor', partnerInput.parse({ name: 'Rival vendor' }));
    expect((await getPartner(other, id))?.number).toBe('V000001');
    expect((await listPartners(hedgile, { role: 'vendor' })).map((p) => p.number)).toEqual([
      'V000001',
    ]);
    expect(await getPartner(hedgile, id)).toBeNull();
  });

  it('AC6 Laimon partner matching only sees the own organisation partners', async () => {
    expect(
      await matchPartner(other, 'vendor', { name: 'Glencore International AG' })
    ).toMatchObject({
      status: 'proposed',
    });
    expect(
      await matchPartner(hedgile, 'vendor', { name: 'Glencore International AG' })
    ).toMatchObject({ status: 'matched' });
  });

  it('AC6 another organisation cannot read or change a Hedgile sales contract draft chat', async () => {
    const id = await createSalesDraft(hedgile, { postingDate: S118360_POSTING_DATE });
    await sendChatMessage(hedgile, { interpret: async () => S118360_ESSENTIALS }, id, 'Traxys ...');
    expect(await getSalesDraft(other, id)).toBeNull();
    expect(await listSalesDrafts(other)).toEqual([]);
    await expect(
      sendChatMessage(other, { interpret: async () => ({ material: 'x' }) }, id, 'x')
    ).rejects.toThrow('not found');
    await expect(editClauses(other, id, [{ id: 'delivery', text: 'x' }])).rejects.toThrow(
      'not found'
    );
    await expect(updateDraftHeader(other, id, { contractNumber: 'S999999' })).rejects.toThrow(
      'not found'
    );
    const hedgileCustomer = (await listPartners(hedgile, { role: 'customer' }))[0]!;
    await expect(setDraftCustomer(other, id, hedgileCustomer.id)).rejects.toThrow('not found');
    expect(await discardSalesDraft(other, id)).toBe(false);
    // the other organisation cannot even link Hedgile's customer to its own draft
    const own = await createSalesDraft(other);
    await expect(setDraftCustomer(other, own, hedgileCustomer.id)).rejects.toMatchObject({
      issues: { customerId: 'Choose one of your customers' },
    });
  });

  it('AC6 another organisation cannot generate or attach the PDF of a Hedgile sales contract draft', async () => {
    const id = await createSalesDraft(hedgile, { postingDate: S118360_POSTING_DATE });
    await sendChatMessage(hedgile, { interpret: async () => S118360_ESSENTIALS }, id, 'Traxys ...');
    await expect(generateSalesContractPdf(other, createTestR2(), id)).rejects.toThrow('not found');
    await generateSalesContractPdf(hedgile, createTestR2(), id);
    expect(await attachDraftPdfToContract(other, id, 'sc_x')).toBeNull();
    expect((await getSalesDraft(hedgile, id))?.salesContractId).toBeNull();
  });

  it("AC6 another organisation cannot read or change Hedgile's test mode", async () => {
    await setTestMode(other, true);
    expect(await getTestMode(other)).toBe(true);
    expect(await getTestMode(hedgile)).toBe(false);
    await setTestMode(hedgile, true);
    await setTestMode(other, false);
    expect(await getTestMode(hedgile)).toBe(true);
  });

  it("AC6 another organisation cannot see Hedgile's people in Settings > Access", async () => {
    const mine = await listAccess(hedgile, { configuredAdminEmail: undefined });
    expect(mine.people.map((p) => p.email)).toEqual(['h@x.test']);
    const theirs = await listAccess(other, { configuredAdminEmail: undefined });
    expect(theirs.people.map((p) => p.email)).toEqual(['r@x.test']);
    expect(theirs.pending).toEqual([]);
  });

  it("AC6 another organisation cannot change or disable Hedgile's people", async () => {
    expect(await changeRole(other, 'mem_u_h', 'user')).toBe(false);
    expect(await setDisabled(other, 'mem_u_h', true, { configuredAdminEmail: undefined })).toBe(
      false
    );
    const row = await db.first<{ role: string; disabledAt: string | null }>(
      `SELECT m.role, u.disabled_at AS "disabledAt" FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.id = 'mem_u_h'`
    );
    expect(row).toEqual({ role: 'admin', disabledAt: null });
  });

  it("AC6 another organisation cannot revoke Hedgile's invitation, and sees none of them", async () => {
    await inviteMember(hedgile, { email: 'pending@x.test', role: 'user' });
    const pending = (await listAccess(hedgile, { configuredAdminEmail: undefined })).pending;
    expect(pending.map((p) => p.email)).toEqual(['pending@x.test']);
    expect(await revokeInvitation(other, pending[0]!.membershipId)).toBe(false);
    expect((await listAccess(other, { configuredAdminEmail: undefined })).pending).toEqual([]);
    expect(
      (await listAccess(hedgile, { configuredAdminEmail: undefined })).pending.map((p) => p.email)
    ).toEqual(['pending@x.test']);
    // the same email can be invited in the other organisation without clashing
    await inviteMember(other, { email: 'pending@x.test', role: 'user' });
  });

  it("AC6 another organisation cannot read Hedgile's recent changes", async () => {
    await setTestMode(hedgile, true);
    // The demo start data's own reset row is listed too ("Demo data reset"), newest first.
    expect((await listRecentChanges(hedgile)).map((c) => c.action)).toEqual([
      'organisation.test_mode_changed',
      'demo.reset',
    ]);
    expect(await listRecentChanges(other)).toEqual([]);
  });

  it("AC6 another organisation cannot read or change Hedgile's parameters", async () => {
    const key = 'three_way_match_tolerance_pct';
    expect(await getParameter(hedgile, key)).toBe(5);
    await setParameter(other, key, 9);
    expect(await getParameter(other, key)).toBe(9);
    expect(await getParameter(hedgile, key)).toBe(5);
    expect(await parameterHistory(hedgile, key)).toEqual([]);
    await setParameter(hedgile, key, 2);
    await setParameter(other, key, 8);
    expect(await getParameter(hedgile, key)).toBe(2);
    expect((await parameterHistory(hedgile, key)).map((c) => c.newValue)).toEqual([2]);
    expect((await parameterHistory(other, key)).map((c) => c.newValue)).toEqual([8, 9]);
  });

  it("AC6 each organisation's new records stay its own", async () => {
    await createCompany(other, companyInput.parse({ name: 'Rival Metals', country: 'DE' }));
    await createMaterial(
      other,
      materialInput.parse({ code: 'NI-CATH', name: 'Their cathodes', metal: 'Nickel' })
    );
    expect((await listCompanies(hedgile)).map((c) => c.name)).toEqual(['Hedgile Limited']);
    expect((await listMaterials(hedgile)).find((m) => m.code === 'NI-CATH')?.name).toBe(
      'Nickel cathodes'
    );
  });

  it("AC6 another organisation cannot change Hedgile's books", async () => {
    const before = await listBookMetals(hedgile);
    const ni = before.find((m) => m.symbol === 'Ni');
    const draft = { status: 'inactive' as const, validFrom: '2018-12-01', validTo: null };
    expect(await setBaseUnits(other, ni?.id ?? '', { baseUom: 'lb', baseCurrency: 'EUR' })).toBe(
      false
    );
    expect(await addPeriod(other, ni?.id ?? '', { ...draft, validFrom: '2030-01-01' })).toBe(false);
    expect(await updatePeriod(other, ni?.periods[0]?.id ?? '', draft)).toBe(false);
    expect(await listBookMetals(hedgile)).toEqual(before);
    // Activating in the other organisation creates its own rows and leaves Hedgile's alone.
    await activateMetal(other, 'Ni');
    expect((await listBookMetals(other)).map((m) => m.symbol)).toEqual(['Ni']);
    expect(await listBookMetals(hedgile)).toEqual(before);
  });

  it("AC6 activating metals in the picker only adds to the caller's own books", async () => {
    const before = await listBookMetals(hedgile);
    // Ni is active in Hedgile, not in the other organisation: it activates there, once.
    await activateMetals(other, ['Ni', 'Cu']);
    expect((await listBookMetals(other)).map((m) => m.symbol).sort()).toEqual(['Cu', 'Ni']);
    expect(await listBookMetals(hedgile)).toEqual(before);
    await expect(activateMetals(other, ['Zn', 'Ni'])).rejects.toThrow();
    expect((await listBookMetals(other)).map((m) => m.symbol).sort()).toEqual(['Cu', 'Ni']);
  });

  it("AC6 another organisation cannot read or change Hedgile's currencies", async () => {
    expect((await getCurrencies(other)).entities).toEqual([]);
    expect(
      await setReportingCurrency(other, {
        companyId: 'co_hedgile_limited',
        reportingCurrency: 'EUR',
      })
    ).toBe(false);
    expect((await getCompany(hedgile, 'co_hedgile_limited'))?.reportingCurrency).toBeNull();
  });

  it("AC6 another organisation cannot see or change Hedgile's metals and references", async () => {
    expect(await listMetals(hedgile)).toHaveLength(2);
    expect(await listMetals(other)).toEqual([]);
    expect(await getMetal(other, 'mtl_ni')).toBeNull();
    expect(await getMetalReference(other, 'ref_lme_ni_cash')).toBeNull();
    expect(await metalUsage(other, 'mtl_ni')).toEqual([]);
    expect(await renameMetal(other, 'mtl_ni', 'Taken')).toBe(false);
    expect(await deleteMetal(other, 'mtl_ni')).toBe(false);
    const ref = referenceInput.parse({ name: 'Mine', source: 'X', sourceType: 'manual' });
    expect(await addReference(other, 'mtl_ni', ref)).toBeNull();
    expect(await updateReference(other, 'ref_lme_ni_cash', ref)).toBe(false);
    expect((await getMetal(hedgile, 'mtl_ni'))?.name).toBe('Nickel');
    expect((await getMetalReference(hedgile, 'ref_lme_ni_cash'))?.name).toBe(
      'LME Nickel Cash Settlement'
    );
    // The same symbol is free in another organisation.
    await createMetal(other, metalInput.parse({ symbol: 'Ni', name: 'Nickel' }));
    expect((await listMetals(hedgile)).map((m) => m.id)).toEqual(['mtl_co', 'mtl_ni']);
  });

  it("AC6 another organisation cannot read or change Hedgile's publication calendars", async () => {
    expect(await getCalendar(other, 'ref_lme_ni_cash')).toBeNull();
    expect(await listCalendars(other)).toEqual([]);
    expect(
      await setWeekdays(other, 'ref_lme_ni_cash', weekdaysInput.parse({ weekdays: [1] }))
    ).toBe(false);
    expect(
      await addHoliday(other, 'ref_lme_ni_cash', holidayInput.parse({ date: '2019-06-03' }))
    ).toBe(false);
    expect(await removeHoliday(other, 'ref_lme_ni_cash', '2019-01-01')).toBe(false);
    // Hedgile's change history is its own.
    await setWeekdays(
      hedgile,
      'ref_lme_ni_cash',
      weekdaysInput.parse({ weekdays: [1, 2, 3, 4, 5] })
    );
    expect(await listCalendarChanges(hedgile)).toHaveLength(1);
    expect(await listCalendarChanges(other)).toEqual([]);
    const lme = await getCalendar(hedgile, 'ref_lme_ni_cash');
    expect(lme?.weekdays).toEqual([1, 2, 3, 4, 5]);
    expect(lme?.holidays).toHaveLength(8);
  });

  it("AC6 units: another organisation's conversions and rounding rules are its own", async () => {
    await saveConversions(other, { units: [{ code: 'lb', factor: '2' }] });
    await saveRounding(other, { valueDecimals: 4, quantityDecimals: 1, tie: 'half_even' });
    await addUnit(other, { code: 'st', name: 'Stone', factor: '0.157473' });
    // Hedgile still has the defaults and none of the other organisation's changes.
    expect((await listUnits(hedgile)).map((u) => [u.code, u.factor])).toEqual([
      ['kg', '1'],
      ['lb', '2.20462262'],
      ['mt', '0.001'],
    ]);
    expect(await getRoundingRules(hedgile)).toEqual({
      valueDecimals: 2,
      quantityDecimals: 5,
      tie: 'half_up',
    });
    expect(await listUnitChanges(hedgile)).toEqual([]);
    // The other organisation sees its own.
    expect((await getUnitSettings(other)).table.lb).toBe('2');
    expect((await getUnitSettings(other)).table.st).toBe('0.157473');
    expect((await getRoundingRules(other)).tie).toBe('half_even');
    expect(await listUnitChanges(other)).toHaveLength(5);
  });

  it('AC6 quality stages: another organisation sees and changes none of them', async () => {
    expect(await listQualityStages(hedgile)).toHaveLength(9);
    expect(await listQualityStages(other)).toEqual([]);
    expect(await activeQualityStages(other)).toEqual([]);
    expect(await getQualityStage(other, 'qs_ta')).toBeNull();
    expect(await setQualityStageActive(other, 'qs_ta', false)).toBe(false);
    expect(await updateQualityStage(other, 'qs_ta', stageInput.parse({ name: 'Hacked' }))).toBe(
      false
    );
    expect((await getQualityStage(hedgile, 'qs_ta'))?.status).toBe('active');
    expect((await getQualityStage(hedgile, 'qs_ta'))?.name).toBe('Typical');
    // The same code is free in another organisation, and stays its own.
    await addQualityStage(other, newStageInput.parse({ code: 'TA', name: 'Their TA' }));
    expect((await listQualityStages(other)).map((s) => s.name)).toEqual(['Their TA']);
    expect(await listQualityStages(hedgile)).toHaveLength(9);
  });
  it('AC6 contracts: another organisation sees, changes and uses none of them', async () => {
    const id = await createContract(hedgile, sampleContract(), '2026-12-08');
    expect(await listContracts(hedgile)).toHaveLength(1);
    expect((await listContractItems(hedgile, id))[0]?.pricing).toHaveLength(2);
    expect(await listContracts(other)).toEqual([]);
    expect(await getContract(other, id)).toBeNull();
    expect(await listContractItems(other, id)).toEqual([]);
    expect(await listPricingConditions(other, id)).toEqual([]);
    expect(await listPricingLines(other, id)).toEqual([]);
    expect(await updateContract(other, id, sampleContract())).toBe(false);
    // The contracts shown on a partner's and a material's page are Hedgile's own only.
    expect(await listContractsOfPartner(hedgile, 'bp_glencore')).toHaveLength(1);
    expect(await listContractsOfMaterial(hedgile, 'mat_m0001')).toHaveLength(1);
    expect(await listContractsOfPartner(other, 'bp_glencore')).toEqual([]);
    expect(await listContractsOfMaterial(other, 'mat_m0001')).toEqual([]);
    // Hedgile's partner, material and metal references cannot be used from the other organisation.
    await expect(createContract(other, sampleContract(), '2026-12-08')).rejects.toBeInstanceOf(
      ContractInputError
    );
    expect((await getContract(hedgile, id))?.items).toHaveLength(1);
  });

  it("AC8 other pricing conditions: another organisation cannot read or write a contract's lump sums", async () => {
    const otherConditions = [{ description: 'Insurance', amount: '2500' }];
    const id = await createContract(hedgile, sampleContract({ otherConditions }), '2026-12-08');
    expect(await listOtherConditions(hedgile, id)).toHaveLength(1);
    expect(await listOtherConditions(other, id)).toEqual([]);
    expect(await getContract(other, id)).toBeNull();
    // a save from the other organisation changes nothing, neither the rows nor their provenance
    expect(
      await updateContract(
        other,
        id,
        sampleContract({ otherConditions: [{ description: 'Hacked', amount: '1' }] })
      )
    ).toBe(false);
    expect((await listOtherConditions(hedgile, id)).map((o) => [o.description, o.amount])).toEqual([
      ['Insurance', '2500'],
    ]);
    expect(await getProvenance(other, 'contract', id, 'other:1')).toBeNull();
    expect((await getProvenance(hedgile, 'contract', id, 'other:1'))?.latest.value).toBe('2500');
  });

  it("impurity penalties: another organisation cannot read or write a contract's penalty schedule", async () => {
    const row = {
      elements: 'As',
      unit: 'pct',
      freeLimit: '0.20',
      step: '0.10',
      ratePerStep: '3.00',
      rejectionLimit: '0.50',
    };
    const id = await createContract(hedgile, sampleContract({ penalties: [row] }), '2026-12-08');
    expect(await listPenalties(hedgile, id)).toHaveLength(1);
    expect(await listPenalties(other, id)).toEqual([]);
    expect(
      await updateContract(
        other,
        id,
        sampleContract({ penalties: [{ ...row, ratePerStep: '99' }] })
      )
    ).toBe(false);
    expect((await listPenalties(hedgile, id)).map((p) => [p.elements, p.ratePerStep])).toEqual([
      ['As', '3'],
    ]);
    expect(await getProvenance(other, 'contract', id, 'penalty:1')).toBeNull();
    expect((await getProvenance(hedgile, 'contract', id, 'penalty:1'))?.latest.value).toBe('3.00');
    // the penalty engine's reads: another organisation gets no result for the contract
    expect(await readContractPenalties(hedgile, [id])).toHaveLength(1);
    expect(await readContractPenalties(other, [id])).toEqual([]);
  });

  it("rejection decision: another organisation cannot see a lot's rejection warning or decide on it", async () => {
    const row = {
      elements: 'As',
      unit: 'pct',
      freeLimit: '0.20',
      step: '0.10',
      ratePerStep: '3.00',
      rejectionLimit: '0.50',
    };
    const contractId = await createContract(
      hedgile,
      sampleContract({ penalties: [row] }),
      '2026-12-08'
    );
    const itemId = (await listContractItems(hedgile, contractId))[0]?.id ?? '';
    const callOffId = await createCallOff(
      hedgile,
      { contractId, itemId, quantity: '10', unit: 'mt', callOffDate: '2026-12-08' },
      '2026-12-08'
    );
    const deliveryId = await createDelivery(
      hedgile,
      { callOffId, deliveryDate: '2026-12-08' },
      '2026-12-08'
    );
    const lotId = await createLot(
      hedgile,
      {
        deliveryId,
        nww: '1000',
        h2oPct: '10',
        deliveryDate: '2026-12-08',
        elements: [{ element: 'Ni', percentage: '40' }],
      },
      '2026-12-08'
    );
    await createAnalysis(
      hedgile,
      {
        lotId,
        stageId: 'qs_pa',
        analysisDate: '2026-12-08',
        elements: [{ element: 'As', percentage: '0.8', basis: 'NDW' }],
      },
      '2026-12-08'
    );
    expect((await getLotPenalty(hedgile, lotId))?.source.rejectionWarning).not.toBeNull();
    expect(await getLotPenalty(other, lotId)).toBeNull();
    await expect(
      recordRejectionDecision(other, lotId, { decision: 'reject', postingDate: '2026-12-08' })
    ).rejects.toBeInstanceOf(RejectionInputError);
    expect((await getLot(hedgile, lotId))?.rejection).toBeNull();
    await recordRejectionDecision(hedgile, lotId, {
      decision: 'reject',
      postingDate: '2026-12-08',
    });
    expect((await getLot(hedgile, lotId))?.rejection?.decision).toBe('reject');
    expect(await getLot(other, lotId)).toBeNull();
  });

  it('contract type: another organisation cannot make or see the automatic call-off of a spot contract', async () => {
    const id = await createContract(
      hedgile,
      sampleContract({ contractType: 'spot' }),
      '2026-12-08'
    );
    expect(await listCallOffs(hedgile, { contractId: id })).toHaveLength(1);
    expect(await listCallOffs(other, { contractId: id })).toEqual([]);
    await syncAutomaticCallOffs(other, id);
    expect(await listCallOffs(hedgile, { contractId: id })).toHaveLength(1);
    expect(await listCallOffs(other, {})).toEqual([]);
  });

  it('AC5 contract events: another organisation cannot record an event date on a contract', async () => {
    const id = await createContract(hedgile, sampleContract(), '2026-12-08');
    expect(await recordContractEvent(other, id, 'holding_title_certificate', '2026-12-09')).toBe(
      false
    );
    expect(await recordContractEvent(other, id, 'delivery', '2026-12-09')).toBe(false);
    expect((await getContract(hedgile, id))?.holdingTitleDate).toBeNull();
    expect((await getContract(hedgile, id))?.deliveryDate).toBe('2019-02-15');
    expect(await recordContractEvent(hedgile, id, 'holding_title_certificate', '2026-12-09')).toBe(
      true
    );
    expect((await getContract(hedgile, id))?.holdingTitleDate).toBe('2026-12-09');
  });

  it('AC6 call-offs, deliveries and lots: another organisation sees and extends none of them', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const itemId = (await listContractItems(hedgile, contractId))[0]?.id ?? '';
    const callOffId = await createCallOff(
      hedgile,
      { contractId, itemId, quantity: '10', unit: 'mt', callOffDate: '2026-12-08' },
      '2026-12-08'
    );
    const deliveryId = await createDelivery(
      hedgile,
      { callOffId, deliveryDate: '2026-12-08' },
      '2026-12-08'
    );
    const lotId = await createLot(
      hedgile,
      {
        deliveryId,
        nww: '1000',
        h2oPct: '10',
        deliveryDate: '2026-12-08',
        elements: [{ element: 'Ni', percentage: '40' }],
      },
      '2026-12-08'
    );
    expect(await listLots(hedgile)).toHaveLength(1);
    expect(await listCallOffs(other)).toEqual([]);
    expect(await listDeliveries(other)).toEqual([]);
    expect(await listLots(other)).toEqual([]);
    expect(await listLots(other, { contractId })).toEqual([]);
    expect(await getCallOff(other, callOffId)).toBeNull();
    expect(await getDelivery(other, deliveryId)).toBeNull();
    expect(await getLot(other, lotId)).toBeNull();
    expect(await getDeliveryTotals(other, deliveryId)).toMatchObject({ lots: 0, nwwKg: '0' });
    expect(await getContractTotals(other, contractId)).toMatchObject({ lots: 0, nwwKg: '0' });
    const own = { contractId, itemId, quantity: '1', unit: 'mt', callOffDate: '2026-12-08' };
    await expect(createCallOff(other, own, '2026-12-08')).rejects.toBeInstanceOf(
      DeliveryInputError
    );
    await expect(
      createDelivery(other, { callOffId, deliveryDate: '2026-12-08' }, '2026-12-08')
    ).rejects.toBeInstanceOf(DeliveryInputError);
    await expect(
      createLot(
        other,
        { deliveryId, nww: '1', h2oPct: '1', deliveryDate: '2026-12-08' },
        '2026-12-08'
      )
    ).rejects.toBeInstanceOf(DeliveryInputError);
    await expect(
      updateLot(other, lotId, {
        deliveryId,
        nww: '1',
        h2oPct: '1',
        deliveryDate: '2026-12-08',
      })
    ).rejects.toBeInstanceOf(DeliveryInputError);
    expect(await getContractTotals(hedgile, contractId)).toMatchObject({ lots: 1, nwwKg: '1000' });
  });

  it('6b1e8df8 declared delivery figures: another organisation neither reads nor changes them', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const itemId = (await listContractItems(hedgile, contractId))[0]?.id ?? '';
    const callOffId = await createCallOff(
      hedgile,
      { contractId, itemId, quantity: '10', unit: 'mt', callOffDate: '2026-12-08' },
      '2026-12-08'
    );
    const declared = {
      declaredQuantity: '100',
      declaredUnit: 'mt',
      declaredSource: 'draft_survey',
      declaredH2oPct: '10',
      declaredAssays: [{ element: 'Ni', percentage: '40' }],
    };
    const deliveryId = await createDelivery(
      hedgile,
      { callOffId, deliveryDate: '2026-12-08', ...declared },
      '2026-12-08'
    );
    expect(await listDeliveries(other)).toEqual([]);
    expect(await getDelivery(other, deliveryId)).toBeNull();
    await expect(
      updateDeliveryDeclared(
        other,
        deliveryId,
        { ...declared, declaredQuantity: '1' },
        '2026-12-08'
      )
    ).rejects.toBeInstanceOf(DeliveryInputError);
    // Another organisation's stage is refused as a stage of the declared analysis.
    await db.execute(
      "INSERT INTO quality_stages (id, organisation_id, code, name, status) VALUES ('qs_other_pa', 'org_rival', 'PA', 'Provisional', 'active')"
    );
    await expect(
      updateDeliveryDeclared(
        hedgile,
        deliveryId,
        { ...declared, declaredStageId: 'qs_other_pa' },
        '2026-12-08'
      )
    ).rejects.toThrow('Choose one of your active quality stages');
    expect((await getDelivery(hedgile, deliveryId))?.declared).toMatchObject({
      quantity: '100',
      ndwKg: '90000',
      assays: [{ element: 'Ni', kg: '36000' }],
    });
  });

  it('6b1e8e06 shipment references of a delivery: another organisation neither reads, changes nor matches them', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const itemId = (await listContractItems(hedgile, contractId))[0]?.id ?? '';
    const callOffId = await createCallOff(
      hedgile,
      { contractId, itemId, quantity: '10', unit: 'mt', callOffDate: '2026-12-08' },
      '2026-12-08'
    );
    const deliveryId = await createDelivery(
      hedgile,
      { callOffId, deliveryDate: '2026-12-08', blNumber: 'PRB-0412', vessel: 'MV Ocean Pearl' },
      '2026-12-08'
    );
    expect(await getDelivery(other, deliveryId)).toBeNull();
    await expect(
      updateDeliveryReferences(other, deliveryId, { blNumber: 'STOLEN' })
    ).rejects.toBeInstanceOf(DeliveryInputError);
    // An invoice the other organisation reads with the same B/L finds none of Hedgile's deliveries.
    expect(await listOpenDeliveries(other)).toEqual([]);
    const links = await proposeLinks(other, {
      kind: 'provisional_invoice',
      contractReference: 'PC000001',
      shipment: { blNumber: 'PRB-0412' },
    });
    expect(links.status).toBe('ask');
    expect(links.delivery).toBeNull();
    expect((await getDelivery(hedgile, deliveryId))?.references).toMatchObject({
      blNumber: 'PRB-0412',
      vessel: 'MV Ocean Pearl',
    });
  });

  it('AC6 inspection lots, analyses and certificates: another organisation sees and extends none of them', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const itemId = (await listContractItems(hedgile, contractId))[0]?.id ?? '';
    const callOffId = await createCallOff(
      hedgile,
      { contractId, itemId, quantity: '10', unit: 'mt', callOffDate: '2026-12-08' },
      '2026-12-08'
    );
    const deliveryId = await createDelivery(
      hedgile,
      { callOffId, deliveryDate: '2026-12-08' },
      '2026-12-08'
    );
    const lotId = await createLot(
      hedgile,
      { deliveryId, nww: '1000', h2oPct: '10', deliveryDate: '2026-12-08' },
      '2026-12-08'
    );
    const inspectionLotId = await createInspectionLot(
      hedgile,
      { deliveryId, lotId, inspector: 'SGS', inspectionDate: '2026-12-08' },
      '2026-12-08'
    );
    const analysisId = await createAnalysis(
      hedgile,
      {
        lotId,
        stageId: 'qs_fa',
        analysisDate: '2026-12-08',
        elements: [{ element: 'Ni', percentage: '40', basis: 'NDW' }],
      },
      '2026-12-08'
    );
    const certificateId = await createCertificate(
      hedgile,
      { inspectionLotId, lotId, analysisId, kind: 'COA', issuer: 'SGS', issuedDate: '2026-12-08' },
      '2026-12-08'
    );
    expect((await getActiveQuality(hedgile, lotId))?.stage?.code).toBe('FA');
    expect(await listInspectionLots(other)).toEqual([]);
    expect(await listAnalyses(other)).toEqual([]);
    expect(await listAnalyses(other, { lotId })).toEqual([]);
    expect(await listCertificates(other)).toEqual([]);
    expect(await getInspectionLot(other, inspectionLotId)).toBeNull();
    expect(await getAnalysis(other, analysisId)).toBeNull();
    expect(await getCertificate(other, certificateId)).toBeNull();
    expect(await getActiveQuality(other, lotId)).toBeNull();
    await expect(
      createInspectionLot(
        other,
        { deliveryId, inspector: 'X', inspectionDate: '2026-12-08' },
        '2026-12-08'
      )
    ).rejects.toBeInstanceOf(QualityInputError);
    await expect(
      createAnalysis(
        other,
        {
          lotId,
          stageId: 'qs_pa',
          analysisDate: '2026-12-08',
          elements: [{ element: 'Ni', percentage: '1', basis: 'NDW' }],
        },
        '2026-12-08'
      )
    ).rejects.toBeInstanceOf(QualityInputError);
    await expect(
      createCertificate(
        other,
        { inspectionLotId, lotId, kind: 'COA', issuer: 'X', issuedDate: '2026-12-08' },
        '2026-12-08'
      )
    ).rejects.toBeInstanceOf(QualityInputError);
    expect(await listAnalyses(hedgile, { lotId })).toHaveLength(1);
  });

  it('AC6 invoices: another organisation sees and writes none of them', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const body = {
      contractId,
      kind: 'provisional',
      invoiceDate: '2026-12-08',
      nww: '1000',
      ndw: '500',
      lines: [{ element: 'Ni', assayPct: '40', payablePct: '75', metalPrice: '1000' }],
    };
    const invoiceId = await createInvoice(hedgile, body, '2026-12-08');
    expect(await listInvoices(hedgile)).toHaveLength(1);
    expect(await listContractInvoices(hedgile, contractId)).toHaveLength(1);
    expect(await listInvoices(other)).toEqual([]);
    expect(await listInvoices(other, { contractId })).toEqual([]);
    expect(await listContractInvoices(other, contractId)).toEqual([]);
    expect(await getInvoice(other, invoiceId)).toBeNull();
    await expect(createInvoice(other, body, '2026-12-08')).rejects.toBeInstanceOf(
      InvoiceInputError
    );
    expect(await listInvoices(hedgile)).toHaveLength(1);
  });

  it('6b1d7e71 provisional invoice confirmed from its draft: another organisation neither confirms it, links its own contract or delivery, nor reads the printed lines', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const itemId = (await listContractItems(hedgile, contractId))[0]?.id ?? '';
    const callOffId = await createCallOff(
      hedgile,
      { contractId, itemId, quantity: '10', unit: 'mt', callOffDate: '2026-12-08' },
      '2026-12-08'
    );
    await db.execute(
      `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, r2_key, filename, content_type, size, fields)
       VALUES ('drf_pi', 'org_hedgile', 'u_h', 'provisional_invoice', 'draft', 'k3', 'pi.pdf', 'application/pdf', 1, $1)`,
      [JSON.stringify(fixtureResponse('provisional_invoice'))]
    );
    const confirmBody = {
      contractId,
      deliveryChoice: 'new',
      callOffId,
      deliveryDate: '2026-12-08',
      invoiceDate: '2026-12-08',
    };
    // another organisation can neither confirm Hedgile's draft nor use Hedgile's contract
    await expect(
      confirmProvisionalInvoiceDraft(other, 'drf_pi', confirmBody, '2026-12-08')
    ).rejects.toBeInstanceOf(DraftClosedError);
    await db.execute(
      `INSERT INTO extraction_drafts (id, organisation_id, user_id, kind, status, r2_key, filename, content_type, size, fields)
       VALUES ('drf_pi_r', 'org_rival', 'u_r', 'provisional_invoice', 'draft', 'k4', 'pi.pdf', 'application/pdf', 1, $1)`,
      [JSON.stringify(fixtureResponse('provisional_invoice'))]
    );
    await expect(
      confirmProvisionalInvoiceDraft(other, 'drf_pi_r', confirmBody, '2026-12-08')
    ).rejects.toThrow('Choose one of your contracts');
    const done = await confirmProvisionalInvoiceDraft(hedgile, 'drf_pi', confirmBody, '2026-12-08');
    expect((await getInvoice(hedgile, done.objectId))?.printed?.priceLines).toHaveLength(2);
    expect(await getInvoice(other, done.objectId)).toBeNull();
    expect(await listContractInvoices(other, contractId)).toEqual([]);
    expect(await listDeliveries(other)).toEqual([]);
    // 6b1d7e86 terms match: the pricing lines and their QP prices are read for the caller's organisation only
    const printedInvoice = await getInvoice(hedgile, done.objectId);
    const contract = await getContract(hedgile, contractId);
    if (!printedInvoice || !contract) throw new Error('invoice and contract expected');
    const terms = (t: typeof hedgile) =>
      invoiceTermsMatch(t, { invoice: printedInvoice, contract, penalty: null, tolerancePct: 5 });
    const payable = (m: Awaited<ReturnType<typeof terms>>) =>
      m.rows.filter((r) => r.key.startsWith('payable:')).map((r) => r.contract);
    expect(payable(await terms(hedgile))).toEqual(['75', '65']);
    expect(payable(await terms(other))).toEqual([null, null]);
  });

  it('AC2 purchase invoice list and reconciliation: another organisation sees none of it', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const invoiceId = await createInvoice(
      hedgile,
      {
        contractId,
        kind: 'provisional',
        invoiceDate: '2026-12-08',
        nww: '1000',
        ndw: '500',
        lines: [{ element: 'Ni', assayPct: '40', payablePct: '75', metalPrice: '1000' }],
      },
      '2026-12-08'
    );
    expect(await listPurchaseInvoiceRows(hedgile)).toHaveLength(1);
    expect((await getInvoiceReconciliation(hedgile, invoiceId))?.id).toBe(invoiceId);
    expect(await listPurchaseInvoiceRows(other)).toEqual([]);
    expect(await getInvoiceReconciliation(other, invoiceId)).toBeNull();
  });

  it('two-step match (6b1d7e9b): the delivery, call-off, other invoices and lots are read for the organisation only', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const [item] = await listContractItems(hedgile, contractId);
    const callOffId = await createCallOff(
      hedgile,
      { contractId, itemId: item?.id, quantity: '10', unit: 'mt', callOffDate: '2026-12-08' },
      '2026-12-08'
    );
    const deliveryId = await createDelivery(
      hedgile,
      {
        callOffId,
        deliveryDate: '2026-12-08',
        declaredQuantity: '10',
        declaredUnit: 'mt',
        declaredH2oPct: '20',
      },
      '2026-12-08'
    );
    const line = { element: 'Ni', assayPct: '40', payablePct: '75', metalPrice: '1000' };
    const body = { contractId, deliveryId, kind: 'provisional', invoiceDate: '2026-12-08' };
    const first = await createInvoice(
      hedgile,
      { ...body, nww: '5000', ndw: '4000', lines: [line] },
      '2026-12-08'
    );
    await createInvoice(
      hedgile,
      { ...body, nww: '5000', ndw: '4000', lines: [line] },
      '2026-12-08'
    );
    const invoice = await getInvoice(hedgile, first);
    const contract = await getContract(hedgile, contractId);
    if (!invoice || !contract) throw new Error('setup');
    const own = await getTwoStepMatch(hedgile, invoice, contract, 1);
    expect(own.steps.find((s) => s.key === 'delivery')?.missing).toBeNull();
    expect(own.doubleInvoicing.others).toHaveLength(1);
    // the same ids from another organisation find no delivery, call-off or invoice
    const theirs = await getTwoStepMatch(other, invoice, contract, 1);
    expect(theirs.steps.find((s) => s.key === 'callOff')?.reference).toBeNull();
    expect(theirs.doubleInvoicing.others).toEqual([]);
  });

  it('AC6 documents on process objects: another organisation lists none and cannot attach', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const bucket = createTestR2();
    const pdf = new File(['%PDF-1.4 x'], 'c.pdf', { type: 'application/pdf' });
    await attachDocument(hedgile, bucket, 'contract', contractId, pdf);
    expect(await listDocuments(hedgile, 'contract', contractId)).toHaveLength(1);
    expect(await listDocuments(other, 'contract', contractId)).toEqual([]);
    await expect(attachDocument(other, bucket, 'contract', contractId, pdf)).rejects.toBeInstanceOf(
      DocumentInputError
    );
    expect(bucket.keys()).toHaveLength(1);
  });

  it('AC6 assisted linking: another organisation is proposed and offered none of them', async () => {
    const contractId = await createContract(
      hedgile,
      sampleContract({ externalNumber: 'P118317' }),
      '2026-12-08'
    );
    const itemId = (await listContractItems(hedgile, contractId))[0]?.id ?? '';
    const callOffId = await createCallOff(
      hedgile,
      { contractId, itemId, quantity: '10', unit: 'mt', callOffDate: '2026-12-08' },
      '2026-12-08'
    );
    const deliveryId = await createDelivery(
      hedgile,
      { callOffId, deliveryDate: '2026-12-08' },
      '2026-12-08'
    );
    const own = await proposeLinks(hedgile, {
      kind: 'proforma_invoice',
      contractReference: 'P118317',
    });
    expect(own.status).toBe('proposed');
    const theirs = await proposeLinks(other, {
      kind: 'proforma_invoice',
      contractReference: 'P118317',
      contractId,
      deliveryId,
    });
    expect(theirs.status).toBe('ask');
    if (theirs.status === 'ask') {
      expect(theirs.contract).toBeNull();
      expect(theirs.openContracts).toEqual([]);
      expect(theirs.openDeliveries).toEqual([]);
    }
    expect(await listOpenContracts(other)).toEqual([]);
    expect(await listOpenDeliveries(other, { contractId })).toEqual([]);
    expect(await listOpenProvisionalInvoices(other, contractId)).toEqual([]);
    await createInspectionLot(
      hedgile,
      { deliveryId, inspector: 'SGS', inspectionDate: '2026-12-08', externalNumber: 'MM/1' },
      '2026-12-08'
    );
    expect(await findInspectionLot(hedgile, deliveryId, 'mm/1')).not.toBeNull();
    expect(await findInspectionLot(other, deliveryId, 'MM/1')).toBeNull();
    const linked = await linkCertificate(other, {
      kind: 'COA',
      clientReference: 'P118317',
      inspectionNumber: 'MM/1',
      deliveryId,
    });
    expect(linked.link.status).toBe('ask');
    expect(linked.inspection).toBeNull();
    await expect(
      registerCertificate(
        other,
        {
          deliveryId,
          kind: 'COI',
          certificateNumber: 'MM/1',
          issuer: 'X',
          issuedDate: '2026-12-08',
        },
        '2026-12-08'
      )
    ).rejects.toBeInstanceOf(QualityInputError);
  });

  it('AC6 contract overview: another organisation gets none of it', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    expect((await getContractOverview(hedgile, contractId))?.contract.id).toBe(contractId);
    expect(await getContractOverview(other, contractId)).toBeNull();
  });

  it('AC6 value snapshots: another organisation sees, records and attributes none of them', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    expect((await listSnapshots(hedgile, contractId)).map((x) => x.event)).toEqual(['contracting']);
    expect(await listSnapshots(other, contractId)).toEqual([]);
    expect(await getWaterfall(other, contractId)).toBeNull();
    expect(
      await recordSnapshot(other, contractId, {
        event: 'quality_update',
        objectType: 'analysis',
        objectId: 'x',
        eventDate: '2026-12-08',
      })
    ).toBeNull();
    expect(await listSnapshots(hedgile, contractId)).toHaveLength(1);
  });

  it('AC6 price review: another organisation sees, explains, accepts and corrects none of the flagged prices', async () => {
    await db.execute(
      `INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, posting_date,
                           review_status, review_previous_date, review_previous_value, review_deviation_pct,
                           review_threshold_pct, review_explanation, review_explanation_source)
       VALUES ('prc_flag', 'org_hedgile', 'ref_lme_ni_cash', '2019-02-01', 13, 'manual', '2026-12-08',
               'flagged', '2019-01-31', 11.1, '17.11712', '10', 'rules text', 'rules')`
    );
    const ask = async () => 'Laimon text';
    expect(await explainFlaggedPrice(other, 'prc_flag', ask)).toBeNull();
    expect(await acceptPrice(other, 'prc_flag')).toBe(false);
    expect(await correctPrice(other, 'prc_flag', '11300.00')).toBe(false);
    expect(await baselineBefore(other, 'ref_lme_ni_cash', '2019-03-01')).toBeNull();
    const row = await db.first<{ review_status: string; review_explanation: string }>(
      "SELECT review_status, review_explanation FROM prices WHERE id = 'prc_flag'"
    );
    expect(row).toEqual({ review_status: 'flagged', review_explanation: 'rules text' });
    // the flagged price is no baseline: the latest trusted price of the reference is
    expect((await baselineBefore(hedgile, 'ref_lme_ni_cash', '2019-03-01'))?.date).not.toBe(
      '2019-02-01'
    );
    expect(await explainFlaggedPrice(hedgile, 'prc_flag', ask)).toMatchObject({ source: 'laimon' });
  });

  it("AC6 metal pricing and hedging lines: another organisation sees and changes none of Hedgile's", async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const lines = await listMetalPricingLines(hedgile, { contractId, kind: 'final' });
    expect(lines).toHaveLength(2);
    const id = lines[0]?.id ?? '';
    expect((await hedgingLinesFor(hedgile, id)).length).toBeGreaterThan(0);
    expect(await listMetalPricingLines(other)).toEqual([]);
    expect(await listMetalPricingLines(other, { contractId })).toEqual([]);
    expect(await getMetalPricingLine(other, id)).toBeNull();
    expect(await hedgingLinesFor(other, id)).toEqual([]);
    await expect(refreshPrices(other, id)).rejects.toThrow();
    await expect(
      generatePricingLines(other, [
        { pricingLineId: id, quantityKgMetal: '1000', eventDate: '2019-02-15' },
      ])
    ).rejects.toThrow();
    expect(await syncHedgingLines(other, contractId)).toEqual({ generated: [], skipped: [] });
    expect(await listContractChanges(other, contractId)).toEqual([]);
    expect((await listHedgingLineRows(hedgile)).lines.length).toBeGreaterThan(0);
    expect((await listHedgingLineRows(other)).lines).toEqual([]);
    expect((await listHedgingLineRows(other, { pricingLineId: id })).lines).toEqual([]);
    expect(await getPricingLineWithLines(other, id)).toBeNull();
  });

  it('AC6 checks: another organisation gets no spec check of a Hedgile contract', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    expect((await checkContractSpec(hedgile, contractId))?.contractId).toBe(contractId);
    expect((await getContractChecks(hedgile, contractId))?.spec.contractId).toBe(contractId);
    expect(await checkContractSpec(other, contractId)).toBeNull();
    expect(await getContractChecks(other, contractId)).toBeNull();
  });

  it('AC6 checks: another organisation gets no goods receipt check of a Hedgile delivery', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const itemId = (await listContractItems(hedgile, contractId))[0]?.id ?? '';
    const callOffId = await createCallOff(
      hedgile,
      { contractId, itemId, quantity: '10', unit: 'mt', callOffDate: '2026-12-08' },
      '2026-12-08'
    );
    const deliveryId = await createDelivery(
      hedgile,
      { callOffId, deliveryDate: '2026-12-08' },
      '2026-12-08'
    );
    expect((await checkReceipt(hedgile, deliveryId))?.deliveryId).toBe(deliveryId);
    expect(await checkReceipt(other, deliveryId)).toBeNull();
    expect((await getContractChecks(other, contractId))?.receipts).toBeUndefined();
  });

  it('AC6 checks: another organisation gets no three-way match of a Hedgile invoice', async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const invoiceId = await createInvoice(
      hedgile,
      {
        contractId,
        kind: 'provisional',
        invoiceDate: '2026-12-08',
        nww: '1000',
        ndw: '500',
        lines: [{ element: 'Ni', assayPct: '40', payablePct: '75', metalPrice: '1000' }],
      },
      '2026-12-08'
    );
    expect((await threeWayMatch(hedgile, invoiceId))?.invoiceId).toBe(invoiceId);
    expect((await getContractChecks(hedgile, contractId))?.matches).toHaveLength(1);
    expect(await threeWayMatch(other, invoiceId)).toBeNull();
    expect(await getContractChecks(other, contractId)).toBeNull();
  });
  it("AC6 valuation runs: another organisation sees, processes and reads none of Hedgile's", async () => {
    const contractId = await createContract(hedgile, sampleContract(), '2026-12-08');
    const run = await startRun(hedgile, { runDate: '2027-01-31' }, { today: '2026-12-08' });
    const done = await processRun(hedgile, run.id);
    expect(done.status).toBe('done');
    expect(await getRunLines(hedgile, run.id)).not.toEqual([]);
    expect((await listRuns(hedgile)).map((r) => r.id)).toEqual([run.id]);
    expect(await listRuns(other)).toEqual([]);
    expect(await getRun(other, run.id)).toBeNull();
    expect(await getRunLines(other, run.id)).toEqual([]);
    expect(await getRunPenalties(other, run.id)).toEqual([]);
    expect(await getRunMetals(other, run.id)).toEqual([]);
    expect((await getMetalReports(hedgile, run.id))?.reports).not.toEqual([]);
    expect(await getMetalReports(other, run.id)).toBeNull();
    expect(await drillDown(other, run.id, 'Nickel', 'purchases.total')).toBeNull();
    await expect(processRun(other, run.id)).rejects.toBeInstanceOf(RunNotFoundError);
    expect((await compareValuationRuns(hedgile, run.id, run.id))?.from.id).toBe(run.id);
    expect(await compareValuationRuns(other, run.id, run.id)).toBeNull();
    await expect(
      startRun(other, { runDate: '2019-05-05', scope: { contractId } })
    ).rejects.toBeInstanceOf(RunInputError);
    const mine = await startRun(other, { runDate: '2019-05-05' });
    const otherDone = await processRun(other, mine.id);
    expect(otherDone).toMatchObject({ status: 'done', progressTotal: 0 });
    expect(await getRunLines(other, mine.id)).toEqual([]);
  });
  it("AC6 strategic inventory lots: another organisation lists none of Hedgile's lots", async () => {
    const mine = await makeLot(hedgile, { deliveryDate: '2018-11-05', nickelOnly: true });
    const listed = await listEligibleLots(hedgile, 'co_hedgile_limited', 'Nickel');
    expect(listed.map((l) => l.lotId)).toEqual([mine.lotId]);
    // the company and the metal are Hedgile's: for another organisation both are refused
    await expect(listEligibleLots(other, 'co_hedgile_limited', 'Nickel')).rejects.toBeInstanceOf(
      StrategicInputError
    );
  });
  it("AC6 strategic build-ups: another organisation books, reads and edits none of Hedgile's", async () => {
    const mine = await makeLot(hedgile, { deliveryDate: '2018-11-05', nickelOnly: true });
    const id = await bookBuild(
      hedgile,
      {
        companyId: 'co_hedgile_limited',
        metal: 'Nickel',
        lotIds: [mine.lotId],
        auditorNoticeAcknowledged: true,
      },
      '2026-12-08'
    );
    expect((await listBuilds(hedgile)).map((b) => b.id)).toEqual([id]);
    expect(await listBuilds(other)).toEqual([]);
    expect(await getBuild(other, id)).toBeNull();
    expect(await updateBuildMemo(other, id, 'mine now')).toBeNull();
    expect((await getBuild(hedgile, id))?.memo).toBe('');
    expect(
      await strategicBuildUp(other, { companyId: null, metal: 'Nickel', asOf: '2030-01-01' })
    ).toBeUndefined();
    await expect(
      bookBuild(
        other,
        {
          companyId: 'co_hedgile_limited',
          metal: 'Nickel',
          lotIds: [mine.lotId],
          auditorNoticeAcknowledged: true,
        },
        '2026-12-08'
      )
    ).rejects.toBeInstanceOf(StrategicInputError);
  });
  it("AC6 strategic memo: another organisation drafts none and sees none of Hedgile's pipeline", async () => {
    const mine = await makeLot(hedgile, { deliveryDate: '2018-11-05', nickelOnly: true });
    const pipeline = await getPipeline(hedgile, 'co_hedgile_limited', 'Nickel', '2019-01-31');
    expect(pipeline.purchases.contracts).toBe(1);
    await expect(
      getPipeline(other, 'co_hedgile_limited', 'Nickel', '2019-01-31')
    ).rejects.toBeInstanceOf(StrategicInputError);
    await expect(
      draftMemo(
        other,
        async () => 'text',
        { companyId: 'co_hedgile_limited', metal: 'Nickel', lotIds: [mine.lotId] },
        '2019-01-31'
      )
    ).rejects.toBeInstanceOf(StrategicInputError);
  });
  it("AC6 demo reset: a reset in Hedgile leaves the other organisation's data alone, and the other organisation cannot reset", async () => {
    await db.exec(
      "INSERT INTO companies (id, organisation_id, name) VALUES ('c_rival', 'org_rival', 'Rival data')"
    );
    await resetDemoData(hedgile, { userId: 'u_h', email: 'h@x.test' }, createTestR2());
    expect((await listCompanies(other)).map((c) => c.name)).toEqual(['Rival data']);
    expect(await getAttachment(hedgile, 'att_h')).toBeNull();
    await db.exec(
      "INSERT INTO attachments (id, organisation_id, object_type, object_id, r2_key, filename, content_type, size) VALUES ('att_h2', 'org_hedgile', 'company', 'x', 'k', 'a.pdf', 'application/pdf', 1)"
    );
    await expect(
      resetDemoData(other, { userId: 'u_r', email: 'r@x.test' }, createTestR2())
    ).rejects.toBeInstanceOf(NotDemoOrganisationError);
    expect(await getAttachment(hedgile, 'att_h2')).not.toBeNull();
  });
  it("AC8 the home summary holds only the signed-in organisation: another organisation sees none of Hedgile's figures", async () => {
    const ownSummary = await getHomeSummary(hedgile);
    expect(ownSummary.counts.companies).toBe(1);
    expect(ownSummary.prices.length).toBeGreaterThan(0);
    expect(ownSummary.waiting.find((w) => w.key === 'drafts')?.count).toBe(1);
    expect(ownSummary.activity?.length).toBeGreaterThan(0);

    const empty = await getHomeSummary(other);
    expect(empty.counts).toEqual({ companies: 0, materials: 0, customers: 0, vendors: 0 });
    expect(empty.setup.filter((s) => s.done)).toEqual([]);
    expect(empty.waiting.map((w) => w.count)).toEqual([0, 0, 0]);
    expect(empty.prices).toEqual([]);
    expect(empty.hedging).toEqual([]);
    expect(empty.contracts).toEqual({ purchase: 0, sales: 0, next: [] });
    // Its activity is its own: none of Hedgile's audit rows (the demo reset) show.
    expect(empty.activity?.some((a) => a.action === 'demo.reset')).toBe(false);
    expect(JSON.stringify(empty)).not.toContain('Hedgile');
  });
  it('AC6 Claude connector: every tool has an isolation probe (run in src/mcp/tools/isolation.test.ts)', () => {
    const probes = toolProbes({
      contractId: 'c',
      itemId: 'i',
      callOffId: 'o',
      deliveryId: 'd',
      lotId: 'l',
      runId: 'r',
      documentId: 'drf_x',
      ruleId: 'rul_x',
    });
    expect(allTools.filter((tool) => !probes[tool.name]).map((tool) => tool.name)).toEqual([]);
  });
});
