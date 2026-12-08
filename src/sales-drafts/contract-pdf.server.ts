/**
 * The sales contract PDF: render the edited wording in the Hedgile template, keep the file in R2 as an
 * attachment of the draft, and hand it to the sales contract once the contracts module has created it.
 */
import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import type { Tenant } from '../tenancy/tenant.js';
import { renderContractPdf } from './pdf.js';
import {
  getRow,
  getSalesDraft,
  partyOf,
  SalesDraftClosedError,
  SalesDraftIncompleteError,
  SalesDraftNotFoundError,
} from './sales-drafts.server.js';

export interface GeneratedContract {
  attachmentId: string;
  filename: string;
  contractNumber: string;
  /** The posting date is before today: shown as a flag, never blocked. */
  backdated: boolean;
}

/**
 * Render the edited wording as the Hedgile PDF, keep it in R2 as an attachment of the draft and close
 * the draft. Needs the contract number and every essential; the user's edited text is what is printed.
 */
export async function generateSalesContractPdf(
  tenant: Tenant,
  bucket: R2Bucket,
  id: string
): Promise<GeneratedContract> {
  const draft = await getSalesDraft(tenant, id);
  if (!draft) throw new SalesDraftNotFoundError();
  if (draft.status !== 'draft') throw new SalesDraftClosedError();
  const issues: Record<string, string> = {};
  if (!draft.contractNumber)
    issues.contractNumber = 'Enter the contract number (for example S118360)';
  if (draft.missing.length) {
    issues.form = `Still missing: ${draft.missing.join(', ')}`;
  }
  if (Object.keys(issues).length) throw new SalesDraftIncompleteError(issues);

  const contractNumber = draft.contractNumber!;
  const party = partyOf(draft.customer);
  const pdf = renderContractPdf({
    contractNumber,
    postingDate: draft.postingDate,
    customer: party
      ? `${party.name} (customer ${party.number})${party.address ? `, ${party.address}` : ''}`
      : (draft.essentials.customerName ?? ''),
    clauses: draft.clauses,
  });
  const attachmentId = newId('att');
  const filename = `${contractNumber}.pdf`;
  const key = `${tenant.organisationId}/sales-drafts/${id}/${filename}`;
  await bucket.put(key, pdf, { httpMetadata: { contentType: 'application/pdf' } });
  try {
    await tenant.db.batch([
      sql(
        `INSERT INTO attachments (id, organisation_id, object_type, object_id, r2_key, filename, content_type, size, uploaded_by)
         VALUES ($1, $2, 'sales_draft', $3, $4, $5, 'application/pdf', $6, $7)`,
        attachmentId,
        tenant.organisationId,
        id,
        key,
        filename,
        pdf.byteLength,
        tenant.userId
      ),
      sql(
        `UPDATE sales_drafts SET status = 'generated', attachment_id = $3, updated_at = now_iso()
          WHERE organisation_id = $1 AND id = $2`,
        tenant.organisationId,
        id,
        attachmentId
      ),
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: 'sales_draft.generated',
        objectType: 'sales_draft',
        objectId: id,
        details: {
          contractNumber,
          attachmentId,
          postingDate: draft.postingDate,
          backdated: draft.backdated,
          editedClauses: draft.clauses.filter((c) => c.edited).map((c) => c.id),
        },
      }),
    ]);
  } catch (error) {
    await bucket.delete(key);
    throw error;
  }
  return { attachmentId, filename, contractNumber, backdated: draft.backdated };
}

/**
 * For the contracts module: once the sales contract exists, attach the generated PDF to it (the
 * attachment moves from the draft to the contract) and remember which contract the draft became.
 * Returns the attachment id, or null when the draft has no generated PDF in this organisation.
 */
export async function attachDraftPdfToContract(
  tenant: Tenant,
  draftId: string,
  salesContractId: string,
  objectType = 'sales_contract'
): Promise<string | null> {
  const row = await getRow(tenant, draftId);
  if (!row || row.status !== 'generated' || !row.attachmentId) return null;
  await tenant.db.batch([
    sql(
      'UPDATE attachments SET object_type = $3, object_id = $4 WHERE organisation_id = $1 AND id = $2',
      tenant.organisationId,
      row.attachmentId,
      objectType,
      salesContractId
    ),
    sql(
      'UPDATE sales_drafts SET sales_contract_id = $3, updated_at = now_iso() WHERE organisation_id = $1 AND id = $2',
      tenant.organisationId,
      draftId,
      salesContractId
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'sales_draft.attached',
      objectType: 'sales_draft',
      objectId: draftId,
      details: { salesContractId, attachmentId: row.attachmentId },
    }),
  ]);
  return row.attachmentId;
}
