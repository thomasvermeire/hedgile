/**
 * Sales contract drafts (H7). Laimon captures the essentials in chat, the Hedgile template turns them
 * into contract wording the user edits in place, and the edited wording becomes a branded PDF kept in
 * R2 as an attachment. A draft is not the contract: `attachDraftPdfToContract` is what the contracts
 * module calls once it has created the sales contract.
 *
 * Laimon never writes figures itself: it only reads what the user said into the essentials
 * (`SalesInterpreter`), the server decides what is still missing, and the user checks everything.
 */
import { auditStatement } from '../db/audit.js';
import { sql } from '../db/client.js';
import { newId } from '../db/ids.js';
import { listMaterials } from '../master-data/materials.server.js';
import { getPartner, pickPartner } from '../partners/partners.server.js';
import type { Partner } from '../partners/partners.js';
import { isBackdated, today } from '../posting/dates.js';
import { matchPartner, nameTokens, type PartnerMatch } from '../laimon/partner-match.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import {
  buildClauses,
  emptyEssentials,
  essentialsSchema,
  mergeEssentials,
  missingFields,
  nextQuestion,
  payableSchema,
  qpRuleSchema,
  refreshClauses,
  type Clause,
  type ContractParty,
  type Essentials,
  type RequiredField,
} from './essentials.js';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** What Laimon read from the user's last message. Claude in production, a fake in tests. */
export interface SalesInterpreter {
  interpret(input: { messages: ChatMessage[]; essentials: Essentials }): Promise<unknown>;
}

export interface SalesDraft {
  id: string;
  status: 'draft' | 'generated' | 'discarded';
  contractNumber: string | null;
  essentials: Essentials;
  clauses: Clause[];
  messages: ChatMessage[];
  customer: Partner | null;
  postingDate: string;
  systemDate: string;
  /** The posting date is before the day the draft was written. */
  backdated: boolean;
  missing: RequiredField[];
  attachmentId: string | null;
  salesContractId: string | null;
  createdAt: string;
}

export class SalesDraftClosedError extends Error {
  constructor() {
    super('This sales contract draft was already generated or discarded');
    this.name = 'SalesDraftClosedError';
  }
}

/** The PDF cannot be generated yet; `issues` is field -> message for the form. */
export class SalesDraftIncompleteError extends Error {
  constructor(readonly issues: Record<string, string>) {
    super('The sales contract is not complete yet');
    this.name = 'SalesDraftIncompleteError';
  }
}

export interface Row {
  id: string;
  status: SalesDraft['status'];
  contractNumber: string | null;
  customerId: string | null;
  essentials: Essentials;
  clauses: Clause[];
  messages: ChatMessage[];
  postingDate: string;
  systemDate: string;
  attachmentId: string | null;
  salesContractId: string | null;
  createdAt: string;
}

const columns = `id, status, contract_number AS "contractNumber", customer_id AS "customerId", essentials,
  clauses, messages, posting_date AS "postingDate", system_date AS "systemDate",
  attachment_id AS "attachmentId", sales_contract_id AS "salesContractId", created_at AS "createdAt"`;

export async function getRow(tenant: Tenant, id: string): Promise<Row | null> {
  return tenant.db.first<Row>(
    `SELECT ${columns} FROM sales_drafts WHERE organisation_id = $1 AND id = $2`,
    [tenant.organisationId, id]
  );
}

export async function getSalesDraft(tenant: Tenant, id: string): Promise<SalesDraft | null> {
  const row = await getRow(tenant, id);
  if (!row) return null;
  const essentials = essentialsSchema.parse(row.essentials);
  const customer = row.customerId ? await getPartner(tenant, row.customerId) : null;
  return {
    ...row,
    essentials,
    customer,
    backdated: isBackdated(row.postingDate, row.systemDate),
    missing: missingFields({ ...essentials, customerId: row.customerId ?? undefined }),
  };
}

export async function listSalesDrafts(
  tenant: Tenant
): Promise<
  Array<Pick<SalesDraft, 'id' | 'status' | 'contractNumber' | 'postingDate' | 'createdAt'>>
> {
  return tenant.db.query(
    `SELECT id, status, contract_number AS "contractNumber", posting_date AS "postingDate", created_at AS "createdAt"
       FROM sales_drafts WHERE organisation_id = $1 AND status <> 'discarded' ORDER BY created_at DESC, id`,
    [tenant.organisationId]
  );
}

/** Start a draft. The posting date is already validated (see `postingDateSchema`); it defaults to today. */
export async function createSalesDraft(
  tenant: Tenant,
  opts: { postingDate?: string; now?: Date } = {}
): Promise<string> {
  const id = newId('sdr');
  const postingDate = opts.postingDate ?? today(opts.now);
  await tenant.db.batch([
    sql(
      `INSERT INTO sales_drafts (id, organisation_id, user_id, essentials, clauses, posting_date)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      id,
      tenant.organisationId,
      tenant.userId,
      JSON.stringify(emptyEssentials),
      JSON.stringify(buildClauses(emptyEssentials)),
      postingDate
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'sales_draft.created',
      objectType: 'sales_draft',
      objectId: id,
      details: { postingDate },
    }),
  ]);
  return id;
}

export function partyOf(partner: Partner | null): ContractParty | undefined {
  if (!partner) return undefined;
  const address = [partner.addressLine1, partner.postalCode, partner.city, partner.country]
    .filter(Boolean)
    .join(', ');
  return { name: partner.name, number: partner.number, ...(address ? { address } : {}) };
}

/**
 * Keep only what is valid from what Laimon read: a value that fails its schema is dropped (and
 * reported) so the missing-fields check asks for it again. Ids are never taken from Laimon.
 */
export function sanitisePatch(raw: unknown): { patch: Partial<Essentials>; rejected: string[] } {
  const patch: Record<string, unknown> = {};
  const rejected: string[] = [];
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const shape = essentialsSchema.shape;
  const scalars = [
    'contractNumber',
    'customerName',
    'material',
    'quantityKg',
    'tolerancePct',
    'shippingHandlingPerWmt',
    'treatmentPerWmt',
    'deliveryDate',
    'currency',
  ] as const;
  for (const key of scalars) {
    const value = input[key];
    if (value === null || value === undefined || value === '') continue;
    const parsed = shape[key].safeParse(typeof value === 'number' ? String(value) : value);
    if (parsed.success && parsed.data !== undefined) patch[key] = parsed.data;
    else rejected.push(key);
  }
  for (const [key, schema] of [
    ['payables', payableSchema],
    ['qpRules', qpRuleSchema],
  ] as const) {
    const items = Array.isArray(input[key]) ? (input[key] as unknown[]) : [];
    const valid = [];
    for (const item of items) {
      const parsed = schema.safeParse(
        item && typeof item === 'object'
          ? Object.fromEntries(
              Object.entries(item).map(([k, v]) => [k, typeof v === 'number' ? String(v) : v])
            )
          : item
      );
      if (parsed.success) valid.push(parsed.data);
      else rejected.push(key);
    }
    if (valid.length) patch[key] = valid;
  }
  return { patch: patch as Partial<Essentials>, rejected: [...new Set(rejected)] };
}

/** Link a material typed in chat to master data by code or name, when exactly one fits. */
async function resolveMaterial(
  tenant: Tenant,
  essentials: Essentials
): Promise<Pick<Essentials, 'material' | 'materialId'>> {
  if (!essentials.material) return {};
  const wanted = essentials.material.trim().toLowerCase();
  const materials = await listMaterials(tenant);
  const hits = materials.filter(
    (m) =>
      m.code.toLowerCase() === wanted ||
      m.name.toLowerCase() === wanted ||
      wanted.startsWith(`${m.code.toLowerCase()} `)
  );
  const hit = hits.length === 1 ? hits[0] : undefined;
  return hit
    ? { material: `${hit.code} ${hit.name}`, materialId: hit.id }
    : { materialId: undefined };
}

export interface ChatResult {
  reply: string;
  draft: SalesDraft;
  /** Set when the customer named in chat is not linked yet: the user picks or confirms a new one. */
  customerMatch: PartnerMatch | null;
}

/** Persist essentials, the refreshed clauses and the chat turns in one batch. */
async function save(
  tenant: Tenant,
  row: Row,
  essentials: Essentials,
  customerId: string | null,
  messages: ChatMessage[],
  audit?: { action: string; details: Record<string, unknown> }
): Promise<void> {
  const customer = customerId ? await getPartner(tenant, customerId) : null;
  const clauses = refreshClauses(row.clauses, buildClauses(essentials, partyOf(customer)));
  const statements = [
    sql(
      `UPDATE sales_drafts SET essentials = $3, clauses = $4, messages = $5, customer_id = $6,
              contract_number = $7, updated_at = now_iso()
        WHERE organisation_id = $1 AND id = $2`,
      tenant.organisationId,
      row.id,
      JSON.stringify(essentials),
      JSON.stringify(clauses),
      JSON.stringify(messages),
      customerId,
      essentials.contractNumber ?? row.contractNumber
    ),
  ];
  if (audit) {
    statements.push(
      auditStatement({
        organisationId: tenant.organisationId,
        userId: tenant.userId,
        action: audit.action,
        objectType: 'sales_draft',
        objectId: row.id,
        details: audit.details,
      })
    );
  }
  await tenant.db.batch(statements);
}

/**
 * One chat turn: Laimon reads the user's message into the essentials, the customer is matched to
 * master data, the clauses are refreshed, and the reply asks only for what is still missing.
 */
export async function sendChatMessage(
  tenant: Tenant,
  interpreter: SalesInterpreter,
  id: string,
  content: string
): Promise<ChatResult> {
  const row = await getRow(tenant, id);
  if (!row) throw new SalesDraftNotFoundError();
  if (row.status !== 'draft') throw new SalesDraftClosedError();
  const current = essentialsSchema.parse(row.essentials);
  const messages: ChatMessage[] = [...row.messages, { role: 'user', content }];

  const raw = await interpreter.interpret({ messages, essentials: current });
  const { patch, rejected } = sanitisePatch(raw);
  let essentials = mergeEssentials(current, patch);
  let customerId = row.customerId;
  let customerMatch: PartnerMatch | null = null;

  const nameChanged =
    patch.customerName !== undefined &&
    nameTokens(patch.customerName).join(' ') !== nameTokens(current.customerName ?? '').join(' ');
  if (nameChanged) customerId = null;
  if (!customerId && essentials.customerName) {
    customerMatch = await matchPartner(tenant, 'customer', { name: essentials.customerName });
    if (customerMatch.status === 'matched') {
      customerId = customerMatch.partner.id;
      essentials = { ...essentials, customerName: customerMatch.partner.name };
      customerMatch = null;
    }
  }
  if (patch.material)
    essentials = { ...essentials, ...(await resolveMaterial(tenant, essentials)) };
  essentials = { ...essentials, customerId: customerId ?? undefined };

  const missing = missingFields(essentials);
  let reply = nextQuestion(missing);
  if (customerMatch?.status === 'ambiguous') {
    reply = `${reply} Several customers fit "${essentials.customerName}": pick the right one.`;
  } else if (customerMatch?.status === 'proposed') {
    reply = `${reply} "${essentials.customerName}" is not in your customers yet: confirm the proposed new customer, or pick another.`;
  }
  if (rejected.length) {
    reply = `I could not read a valid value for: ${rejected.join(', ')}. ${reply}`;
  }
  messages.push({ role: 'assistant', content: reply });
  await save(tenant, row, essentials, customerId, messages, {
    action: 'sales_draft.chat',
    details: { patch, rejected, missing },
  });
  const draft = await getSalesDraft(tenant, id);
  if (!draft) throw new SalesDraftNotFoundError();
  return { reply, draft, customerMatch };
}

export class SalesDraftNotFoundError extends Error {
  constructor() {
    super('Sales contract draft not found');
    this.name = 'SalesDraftNotFoundError';
  }
}

/** The user picked (or just created) the customer: link it, only if it is one of this organisation's customers. */
export async function setDraftCustomer(
  tenant: Tenant,
  id: string,
  partnerId: string
): Promise<SalesDraft> {
  const row = await getRow(tenant, id);
  if (!row) throw new SalesDraftNotFoundError();
  if (row.status !== 'draft') throw new SalesDraftClosedError();
  const partner = await pickPartner(tenant, partnerId, 'customer');
  if (!partner) throw new SalesDraftIncompleteError({ customerId: 'Choose one of your customers' });
  const essentials = {
    ...essentialsSchema.parse(row.essentials),
    customerName: partner.name,
    customerId: partner.id,
  };
  await save(tenant, row, essentials, partner.id, row.messages, {
    action: 'sales_draft.customer_set',
    details: { customerId: partner.id, number: partner.number },
  });
  return (await getSalesDraft(tenant, id))!;
}

/** Fields the user types directly instead of through chat. */
export async function updateDraftHeader(
  tenant: Tenant,
  id: string,
  input: { contractNumber?: string; postingDate?: string }
): Promise<SalesDraft> {
  const row = await getRow(tenant, id);
  if (!row) throw new SalesDraftNotFoundError();
  if (row.status !== 'draft') throw new SalesDraftClosedError();
  const essentials = essentialsSchema.parse(row.essentials);
  if (input.contractNumber !== undefined) {
    const parsed = essentialsSchema.shape.contractNumber.safeParse(input.contractNumber);
    if (!parsed.success) {
      throw new SalesDraftIncompleteError({
        contractNumber: parsed.error.issues[0]?.message ?? 'Invalid number',
      });
    }
    essentials.contractNumber = parsed.data;
    const taken = await tenant.db.first(
      `SELECT 1 FROM sales_drafts WHERE organisation_id = $1 AND contract_number = $2 AND id <> $3 AND status <> 'discarded'`,
      [tenant.organisationId, parsed.data, id]
    );
    if (taken) {
      throw new SalesDraftIncompleteError({
        contractNumber: `Contract ${parsed.data} already has a draft`,
      });
    }
  }
  await tenant.db.batch([
    sql(
      `UPDATE sales_drafts SET essentials = $3, contract_number = $4, posting_date = $5, updated_at = now_iso()
        WHERE organisation_id = $1 AND id = $2`,
      tenant.organisationId,
      id,
      JSON.stringify(essentials),
      essentials.contractNumber ?? null,
      input.postingDate ?? row.postingDate
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'sales_draft.header_changed',
      objectType: 'sales_draft',
      objectId: id,
      details: { ...input },
    }),
  ]);
  return (await getSalesDraft(tenant, id))!;
}

/** The user edited the wording in place: store their text and mark those clauses as edited. */
export async function editClauses(
  tenant: Tenant,
  id: string,
  edits: ReadonlyArray<{ id: string; text: string }>
): Promise<SalesDraft> {
  const row = await getRow(tenant, id);
  if (!row) throw new SalesDraftNotFoundError();
  if (row.status !== 'draft') throw new SalesDraftClosedError();
  const unknown = edits.filter((e) => !row.clauses.some((c) => c.id === e.id)).map((e) => e.id);
  if (unknown.length) {
    throw new SalesDraftIncompleteError({ clauses: `Unknown clause: ${unknown.join(', ')}` });
  }
  const clauses = row.clauses.map((clause) => {
    const edit = edits.find((e) => e.id === clause.id);
    if (!edit || edit.text === clause.text) return clause;
    return { ...clause, text: edit.text, edited: true };
  });
  const changed = clauses.filter((c, i) => c !== row.clauses[i]).map((c) => c.id);
  await tenant.db.batch([
    sql(
      'UPDATE sales_drafts SET clauses = $3, updated_at = now_iso() WHERE organisation_id = $1 AND id = $2',
      tenant.organisationId,
      id,
      JSON.stringify(clauses)
    ),
    auditStatement({
      organisationId: tenant.organisationId,
      userId: tenant.userId,
      action: 'sales_draft.wording_edited',
      objectType: 'sales_draft',
      objectId: id,
      details: { clauses: changed },
    }),
  ]);
  return (await getSalesDraft(tenant, id))!;
}

export async function discardSalesDraft(tenant: Tenant, id: string): Promise<boolean> {
  const done = await tenant.db.execute(
    `UPDATE sales_drafts SET status = 'discarded', updated_at = now_iso()
      WHERE organisation_id = $1 AND id = $2 AND status = 'draft'`,
    [tenant.organisationId, id]
  );
  return done > 0;
}
