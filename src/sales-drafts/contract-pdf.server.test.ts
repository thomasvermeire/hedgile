import { beforeEach, describe, expect, it } from 'vitest';
import { listAttachments } from '../master-data/attachments.server';
import { createTestDb, runSqlFile, type TestDb } from '../test/db';
import { createTestR2 } from '../test/r2';
import type { Tenant } from '../tenancy/tenant';
import { S118360_ESSENTIALS, S118360_POSTING_DATE } from './s118360.fixture';
import { attachDraftPdfToContract, generateSalesContractPdf } from './contract-pdf.server';
import {
  createSalesDraft,
  editClauses,
  getSalesDraft,
  sendChatMessage,
  SalesDraftClosedError,
  SalesDraftIncompleteError,
  updateDraftHeader,
  type SalesInterpreter,
} from './sales-drafts.server';

/** A fake Laimon: answers each message with the next prepared reading. */
function fakeInterpreter(...readings: unknown[]): SalesInterpreter & { calls: number } {
  let i = 0;
  return {
    calls: 0,
    async interpret() {
      this.calls += 1;
      return readings[i++] ?? {};
    },
  };
}

describe('sales contract drafts', () => {
  let db: TestDb;
  let tenant: Tenant;
  const bucket = createTestR2();

  beforeEach(async () => {
    db = await createTestDb();
    await db.exec(
      `INSERT INTO users (id, issuer, subject, email) VALUES ('u1', 'test', 'u1', 'a@x.test');`
    );
    await runSqlFile(db, 'db/reset-demo.sql');
    tenant = {
      db,
      organisationId: 'org_hedgile',
      organisationName: 'Hedgile',
      userId: 'u1',
      email: 'a@x.test',
      userName: null,
      role: 'user',
    };
  });

  async function completeDraft(): Promise<string> {
    const id = await createSalesDraft(tenant, { postingDate: S118360_POSTING_DATE });
    await sendChatMessage(
      tenant,
      fakeInterpreter(S118360_ESSENTIALS),
      id,
      'Traxys wants M-0001 ...'
    );
    return id;
  }

  it('AC1 (PDF) the edited wording is rendered in a Hedgile PDF attached to the draft in R2', async () => {
    const id = await completeDraft();
    await editClauses(tenant, id, [{ id: 'delivery', text: 'Delivered CIF Shanghai.' }]);
    const result = await generateSalesContractPdf(tenant, bucket, id);
    const [attachment] = await listAttachments(tenant, 'sales_draft');
    expect(attachment).toMatchObject({
      id: result.attachmentId,
      objectId: id,
      filename: 'S118360.pdf',
      contentType: 'application/pdf',
    });
    const stored = await bucket.get(attachment!.r2Key);
    const text = await new Response(stored!.body).text();
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('Hedgile');
    expect(text).toContain('Delivered CIF Shanghai.');
    expect(attachment!.size).toBeGreaterThan(500);
  });

  it('AC1 (PDF) is refused while essentials are missing, or after it was generated', async () => {
    const id = await createSalesDraft(tenant);
    await expect(generateSalesContractPdf(tenant, bucket, id)).rejects.toMatchObject({
      issues: { contractNumber: expect.any(String), form: expect.stringContaining('customer') },
    });
    const done = await completeDraft();
    await generateSalesContractPdf(tenant, bucket, done);
    await expect(generateSalesContractPdf(tenant, bucket, done)).rejects.toBeInstanceOf(
      SalesDraftClosedError
    );
    await expect(editClauses(tenant, done, [{ id: 'delivery', text: 'x' }])).rejects.toBeInstanceOf(
      SalesDraftClosedError
    );
  });

  it('AC2 the contract is saved as S118360, and a number can only belong to one live draft', async () => {
    const id = await completeDraft();
    const result = await generateSalesContractPdf(tenant, bucket, id);
    expect(result.contractNumber).toBe('S118360');
    const draft = (await getSalesDraft(tenant, id))!;
    expect(draft).toMatchObject({
      status: 'generated',
      contractNumber: 'S118360',
      attachmentId: result.attachmentId,
    });

    const other = await createSalesDraft(tenant);
    await expect(
      updateDraftHeader(tenant, other, { contractNumber: 'S118360' })
    ).rejects.toMatchObject({
      issues: { contractNumber: expect.stringContaining('already has a draft') },
    });
    await expect(updateDraftHeader(tenant, other, { contractNumber: 'X1' })).rejects.toBeInstanceOf(
      SalesDraftIncompleteError
    );
  });

  it('AC3 a backdated posting date is flagged, on the draft, on generation and in the audit trail', async () => {
    const id = await completeDraft();
    const draft = (await getSalesDraft(tenant, id))!;
    expect(draft.postingDate).toBe('2018-11-18');
    expect(draft.backdated).toBe(true);
    const result = await generateSalesContractPdf(tenant, bucket, id);
    expect(result.backdated).toBe(true);
    const entry = await db.first<{ details: { backdated: boolean } }>(
      "SELECT details FROM audit_log WHERE object_id = $1 AND action = 'sales_draft.generated'",
      [id]
    );
    expect(entry?.details.backdated).toBe(true);
  });

  it('AC3 a posting date of today is not flagged', async () => {
    const id = await createSalesDraft(tenant);
    expect((await getSalesDraft(tenant, id))!.backdated).toBe(false);
    const moved = await updateDraftHeader(tenant, id, { postingDate: '2018-11-18' });
    expect(moved.backdated).toBe(true);
  });

  it('hands the generated PDF to the contracts module: it moves to the sales contract', async () => {
    const id = await completeDraft();
    const { attachmentId } = await generateSalesContractPdf(tenant, bucket, id);
    expect(await attachDraftPdfToContract(tenant, id, 'sc_1')).toBe(attachmentId);
    expect(await listAttachments(tenant, 'sales_draft')).toHaveLength(0);
    expect(await listAttachments(tenant, 'sales_contract')).toMatchObject([
      { id: attachmentId, objectId: 'sc_1' },
    ]);
    expect((await getSalesDraft(tenant, id))!.salesContractId).toBe('sc_1');
  });

  it('has nothing to hand over before the PDF is generated', async () => {
    const id = await completeDraft();
    expect(await attachDraftPdfToContract(tenant, id, 'sc_1')).toBeNull();
  });
});
