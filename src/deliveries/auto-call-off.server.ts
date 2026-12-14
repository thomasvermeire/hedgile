import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { errorMessage, reportNotice } from '../notices/notices.server.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import type { Tenant } from '../tenancy/tenant.js';

interface Row {
  contractNumber: string;
  contractDate: string;
  postingDate: string;
  itemId: string;
  lineNo: number;
  quantity: string;
  unit: string;
  basis: string | null;
  element: string | null;
  callOffId: string | null;
  callOffNumber: string | null;
  callOffQuantity: string | null;
  callOffUnit: string | null;
  callOffBasis: string | null;
  callOffElement: string | null;
  callOffDate: string | null;
  deliveries: number;
}

/**
 * Keep the automatic call-offs of a spot contract in step with its items. A spot contract is one delivery, but
 * a delivery always hangs under a call-off, so Hedgile makes the call-off: one per item (`call_offs.automatic`,
 * at most one per item by a unique index). It references the item (`item_id`) and its quantity, unit and basis
 * columns are copies kept equal by this sync, never typed by hand; the tolerance is read from the item when a
 * call-off is listed (no copy). Its date is the contract's delivery date, else its start date.
 *
 * - missing: created (audit `call_off.created` with `automatic: true`, number `<contract>/<nn>` like any call-off);
 * - differs and has no delivery: updated (audit `call_off.auto_updated`);
 * - differs and has a delivery: left as it is and reported (a notice; the call-off reads `changeFlagged`).
 * Term contracts and contracts without a type are not touched: a spot contract changed to term keeps the
 * automatic call-offs it has. Never fails the save: a failure becomes a notice. Two database calls, however
 * many items (every call is a Worker subrequest); none when the caller passes a saved type other than spot.
 */
export async function syncAutomaticCallOffs(
  tenant: Tenant,
  contractId: string,
  /** The type just saved, when the caller knows it: anything but spot needs no database call at all. */
  savedType?: string | null
): Promise<void> {
  if (savedType !== undefined && savedType !== 'spot') return;
  try {
    await sync(tenant, contractId);
  } catch (error) {
    reportNotice(
      tenant,
      { title: 'Call-off not made', reason: errorMessage(error) },
      { message: 'Automatic call-off sync failed', fields: { contractId } }
    );
  }
}

async function sync(tenant: Tenant, contractId: string): Promise<void> {
  const org = tenant.organisationId;
  const rows = await tenant.db.query<Row>(
    `SELECT c.number AS "contractNumber", COALESCE(c.delivery_date, c.start_date) AS "contractDate",
            c.posting_date AS "postingDate", i.id AS "itemId", i.line_no AS "lineNo",
            trim_scale(i.quantity)::text AS quantity, i.unit, i.quantity_basis AS basis,
            i.quantity_basis_element AS element, o.id AS "callOffId", o.number AS "callOffNumber",
            trim_scale(o.quantity)::text AS "callOffQuantity", o.unit AS "callOffUnit",
            o.quantity_basis AS "callOffBasis", o.quantity_basis_element AS "callOffElement",
            o.call_off_date AS "callOffDate",
            (SELECT COUNT(*)::int FROM deliveries d WHERE d.call_off_id = o.id) AS deliveries
       FROM contracts c
       JOIN contract_items i ON i.contract_id = c.id AND i.organisation_id = c.organisation_id
       LEFT JOIN call_offs o ON o.item_id = i.id AND o.automatic
      WHERE c.organisation_id = $1 AND c.id = $2 AND c.contract_type = 'spot'
      ORDER BY i.line_no`,
    [org, contractId]
  );
  const statements: Statement[] = [];
  for (const r of rows) {
    if (!r.callOffId) {
      statements.push(...createStatements(tenant, contractId, r));
      continue;
    }
    const same =
      r.callOffQuantity === r.quantity &&
      r.callOffUnit === r.unit &&
      r.callOffBasis === r.basis &&
      r.callOffElement === r.element &&
      r.callOffDate === r.contractDate;
    if (same) continue;
    if (r.deliveries > 0) {
      reportNotice(
        tenant,
        {
          title: `Call-off ${r.callOffNumber ?? ''} not updated`,
          reason: `${r.contractNumber} item ${r.lineNo} changed, but call-off ${r.callOffNumber ?? ''} already has a delivery, so it keeps its old terms. Check the call-off against the item.`,
        },
        {
          message: 'Automatic call-off differs from its item and has deliveries',
          fields: { contractId, callOffId: r.callOffId },
        }
      );
      continue;
    }
    statements.push(
      sql(
        `UPDATE call_offs SET quantity = $1, unit = $2, quantity_basis = $3, quantity_basis_element = $4,
                call_off_date = $5
          WHERE organisation_id = $6 AND id = $7 AND automatic`,
        r.quantity,
        r.unit,
        r.basis,
        r.element,
        r.contractDate,
        org,
        r.callOffId
      ),
      auditStatement({
        organisationId: org,
        userId: tenant.userId,
        action: 'call_off.auto_updated',
        objectType: 'call_off',
        objectId: r.callOffId,
        details: {
          contractId,
          itemId: r.itemId,
          before: {
            quantity: r.callOffQuantity,
            unit: r.callOffUnit,
            quantityBasis: r.callOffBasis,
            quantityBasisElement: r.callOffElement,
            callOffDate: r.callOffDate,
          },
          after: {
            quantity: r.quantity,
            unit: r.unit,
            quantityBasis: r.basis,
            quantityBasisElement: r.element,
            callOffDate: r.contractDate,
          },
        },
      })
    );
  }
  if (statements.length > 0) await tenant.db.batch(statements);
}

type NewCallOff = Pick<
  Row,
  | 'contractNumber'
  | 'contractDate'
  | 'postingDate'
  | 'itemId'
  | 'lineNo'
  | 'quantity'
  | 'unit'
  | 'basis'
  | 'element'
>;

/** The writes of one automatic call-off (insert, provenance, audit `call_off.created`). */
function createStatements(tenant: Tenant, contractId: string, r: NewCallOff): Statement[] {
  const org = tenant.organisationId;
  const id = newId('co');
  return [
    sql(
      `INSERT INTO call_offs (id, organisation_id, contract_id, item_id, number, quantity, unit, call_off_date,
                              posting_date, created_by, quantity_basis, quantity_basis_element, automatic)
       SELECT $1, $2, $3, $4, $5 || '/' || lpad((COUNT(*) + 1)::text, 2, '0'), $6, $7, $8, $9, $10, $11, $12, true
         FROM call_offs WHERE contract_id = $3`,
      id,
      org,
      contractId,
      r.itemId,
      r.contractNumber,
      r.quantity,
      r.unit,
      r.contractDate,
      r.postingDate,
      tenant.userId,
      r.basis,
      r.element
    ),
    provenanceStatement(tenant, {
      objectType: 'call_off',
      objectId: id,
      field: 'quantity',
      value: r.quantity,
      trigger: 'quantity',
      mode: 'automatic',
      formula: 'quantity of the contract item (automatic call-off of a spot contract)',
      inputs: [{ name: 'Contract item', value: `${r.contractNumber} item ${r.lineNo}` }],
    }),
    auditStatement({
      organisationId: org,
      userId: tenant.userId,
      action: 'call_off.created',
      objectType: 'call_off',
      objectId: id,
      details: {
        contractId,
        itemId: r.itemId,
        automatic: true,
        quantity: r.quantity,
        unit: r.unit,
        quantityBasis: r.basis,
        quantityBasisElement: r.element,
        callOffDate: r.contractDate,
      },
    }),
  ];
}

/**
 * The automatic call-offs of a contract written in the same atomic batch (a draft confirmed): one per item
 * of a spot contract, exactly what `syncAutomaticCallOffs` would create right after the save, without a
 * database call. None for a term or untyped contract.
 */
export function newContractCallOffStatements(
  tenant: Tenant,
  contract: {
    id: string;
    number: string;
    contractType: string | null | undefined;
    /** The contract's delivery date, else its start date. */
    callOffDate: string;
    postingDate: string;
    items: ReadonlyArray<{
      itemId: string;
      lineNo: number;
      quantity: string;
      unit: string;
      basis: string | null;
      element: string | null;
    }>;
  }
): Statement[] {
  if (contract.contractType !== 'spot') return [];
  return contract.items.flatMap((item) =>
    createStatements(tenant, contract.id, {
      contractNumber: contract.number,
      contractDate: contract.callOffDate,
      postingDate: contract.postingDate,
      ...item,
    })
  );
}
