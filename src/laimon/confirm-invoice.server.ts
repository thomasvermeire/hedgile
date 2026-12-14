/**
 * Confirming a provisional invoice draft (story 6b1d7e71): the invoice stores everything the document
 * prints (header, weight lines, contained metals, metal price lines, charge lines, totals, due date, the
 * PDF), linked to the contract and to a delivery the person picks or creates here. A delivery created
 * here takes its declared figures (WMT, H2O %, assays) from the invoice with source 'provisional invoice';
 * an existing delivery that already has declared figures keeps them (the two-step match compares them
 * later). The shipment references the invoice prints (B/L, vessel, shipment number ..., story 6b1e8e06)
 * go onto a new delivery, and onto the empty reference fields of an existing one. No lot is created and
 * nothing is recalculated: the F9 columns hold the printed totals.
 *
 * All or nothing, like the contract confirm (bug 6b1f1132): everything is read first, then ONE atomic batch
 * claims the draft and writes the invoice, its printed lines, the delivery and its declared figures, the
 * provenance, the attachment and the audit rows. Only the hedging sync of a delivery that got declared
 * figures runs after it (it never fails the confirm: a notice instead).
 */
import { z, ZodError } from 'zod';
import { auditStatement } from '../db/audit.js';
import { sql, type Statement } from '../db/client.js';
import { newId } from '../db/ids.js';
import { FieldInputError } from '../contracts/input-error.js';
import { declaredInput, type DeclaredFigures } from '../deliveries/declared.js';
import { declaredAudit, declaredStatements } from '../deliveries/declared.server.js';
import { getDelivery, listCallOffs, referenceValues } from '../deliveries/deliveries.server.js';
import {
  NO_SHIPMENT_REFERENCES,
  SHIPMENT_REFERENCE_FIELDS,
  blDateProblem,
  referencesFromDraftFields,
  type ShipmentReferenceField,
  type ShipmentReferences,
} from '../deliveries/references.js';
import { hedgeContract } from '../hedging/contract-sync.server.js';
import type { PrintedInvoice } from '../invoices/invoices.js';
import { referencesFromDraft } from '../linking/draft-references.js';
import { proposeLinks } from '../linking/linking.server.js';
import { isIsoDate } from '../posting/dates.js';
import { provenanceStatement } from '../provenance/provenance.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import { getUnitSettings } from '../units/settings.server.js';
import { isCurrencyCode } from '../currencies/currencies.js';
import { ContractConfirmNotSavedError, type Confirmed } from './confirm.server.js';
import {
  claimDraftStatement,
  DraftClosedError,
  DraftFileMissingError,
  finishDraftStatements,
  type ClaimedDraft,
} from './drafts.server.js';
import {
  declaredFromInvoice,
  dueDateOf,
  printedInvoiceOf,
  printedTotals,
  weightsInKg,
} from './invoice-printed.js';

/** Confirming an invoice draft did not finish: nothing was saved and the draft is still open. */
export class InvoiceConfirmNotSavedError extends ContractConfirmNotSavedError {
  constructor(cause: unknown) {
    super(cause);
    this.name = 'InvoiceConfirmNotSavedError';
  }
}

export const deliveryChoices = ['existing', 'new', 'none'] as const;

const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => (v ? v : null));
const optionalDate = z
  .union([z.string().trim(), z.null()])
  .optional()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || isIsoDate(v), 'Enter a valid date (YYYY-MM-DD)');

/** What the person confirms: the link, the delivery choice and the header fields of the confirm form. */
export const provisionalConfirmInput = z
  .object({
    contractId: z.string().trim().min(1, 'Choose a contract'),
    deliveryChoice: z.enum(deliveryChoices, {
      error: 'Choose a delivery of the contract, create one, or choose to leave it without one',
    }),
    deliveryId: optionalText(60),
    callOffId: optionalText(60),
    deliveryDate: optionalDate,
    externalNumber: optionalText(60),
    invoiceDate: z.string().trim().refine(isIsoDate, 'Enter a valid date (YYYY-MM-DD)'),
    dueDate: optionalDate,
    currency: z
      .union([z.string().trim().toUpperCase(), z.null()])
      .optional()
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || isCurrencyCode(v), 'Choose a currency from the list'),
  })
  .superRefine((v, ctx) => {
    if (v.deliveryChoice === 'existing' && !v.deliveryId) {
      ctx.addIssue({ code: 'custom', path: ['deliveryId'], message: 'Choose a delivery' });
    }
    if (v.deliveryChoice === 'new' && !v.deliveryDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['deliveryDate'],
        message: 'Enter the delivery date of the new delivery',
      });
    }
  });

interface DraftRow {
  id: string;
  kind: string;
  r2Key: string | null;
  filename: string;
  contentType: string | null;
  size: number | null;
  fields: ClaimedDraft['fields'];
  status: string;
  objectId: string | null;
  invoiceContractId: string | null;
}

interface ContractRow {
  id: string;
  number: string;
  currency: string;
  status: string;
  direction: string;
  paymentDaysProvisional: number | null;
  provisionalPct: string;
}

/** Whether a delivery already carries declared figures (any of them). */
export function hasDeclared(d: DeclaredFigures): boolean {
  return d.quantity !== null || d.source !== null || d.h2oPct !== null || d.assays.length > 0;
}

const isFieldError = (error: unknown) =>
  error instanceof FieldInputError ||
  error instanceof DraftClosedError ||
  error instanceof DraftFileMissingError ||
  error instanceof ZodError;

/** The provenance of a figure the document prints (stored as printed, nothing worked out). */
const printedSource = (number: string | null) => `printed on invoice ${number ?? ''}`.trim();

export async function confirmProvisionalInvoiceDraft(
  tenant: Tenant,
  draftId: string,
  rawInput: unknown,
  postingDate: string
): Promise<Confirmed & { details: Record<string, unknown>; alreadyConfirmed?: boolean }> {
  try {
    return await confirmProvisional(tenant, draftId, rawInput, postingDate);
  } catch (error) {
    if (isFieldError(error) || error instanceof ContractConfirmNotSavedError) throw error;
    throw new InvoiceConfirmNotSavedError(error);
  }
}

async function confirmProvisional(
  tenant: Tenant,
  draftId: string,
  rawInput: unknown,
  postingDate: string
): Promise<Confirmed & { details: Record<string, unknown>; alreadyConfirmed?: boolean }> {
  const org = tenant.organisationId;
  const found = await tenant.db.first<DraftRow>(
    `SELECT d.id, d.kind, d.r2_key AS "r2Key", d.filename, d.content_type AS "contentType", d.size,
            d.fields, d.status, d.object_id AS "objectId",
            (SELECT i.contract_id FROM invoices i WHERE i.organisation_id = d.organisation_id
                AND i.id = d.object_id) AS "invoiceContractId"
       FROM extraction_drafts d
      WHERE d.organisation_id = $1 AND d.id = $2 AND d.kind = 'provisional_invoice'`,
    [org, draftId]
  );
  if (!found || found.status === 'discarded') throw new DraftClosedError();
  if (found.status === 'confirmed' && found.objectId && found.invoiceContractId) {
    return alreadyConfirmed(found.objectId, found.invoiceContractId);
  }
  if (found.r2Key === null || found.contentType === null || found.size === null) {
    throw new DraftFileMissingError();
  }
  const draft: ClaimedDraft = {
    id: found.id,
    kind: found.kind,
    r2Key: found.r2Key,
    filename: found.filename,
    contentType: found.contentType,
    size: found.size,
    fields: found.fields,
  };

  const input = provisionalConfirmInput.parse(rawInput);
  const read = printedInvoiceOf(draft.fields);
  const [problem] = Object.entries(read.problems);
  if (problem) throw new FieldInputError(problem[0], `${problem[1]}: correct it in the draft`);
  const { printed } = read;
  const required: [string, string | null, string][] = [
    ['totalWmt', printed.totalWmt, 'total wet weight'],
    ['dmt', printed.dmt, 'dry weight'],
    ['totalValue', read.totalValue, 'total value'],
    ['provisionalAmountDue', read.provisionalAmountDue, 'provisional amount due'],
  ];
  for (const [field, value, label] of required) {
    if (value === null) {
      throw new FieldInputError(field, `The draft has no ${label}: correct it in the draft first`);
    }
  }
  if (printed.priceLines.length === 0) {
    throw new FieldInputError(
      'metalLines',
      'The draft has no metal lines: correct it in the draft first'
    );
  }

  // The shipment references the invoice prints go onto the delivery (a new one, or the empty fields of
  // an existing one), so a later invoice of the same shipment finds it.
  const printedRefs = referencesFromDraftFields(draft.fields);
  const blDate = blDateProblem(printedRefs.blDate);
  if (blDate) throw new FieldInputError('blDate', `${blDate}: correct it in the draft first`);

  const contract = await tenant.db.first<ContractRow>(
    `SELECT id, number, currency, status, direction,
            payment_days_provisional AS "paymentDaysProvisional",
            trim_scale(provisional_pct)::text AS "provisionalPct"
       FROM contracts WHERE organisation_id = $1 AND id = $2`,
    [org, input.contractId]
  );
  if (!contract) throw new FieldInputError('contractId', 'Choose one of your contracts');

  // The delivery: one of the contract's, a new one under a call-off of the contract, or none (chosen).
  let deliveryId: string | null = null;
  let newDelivery: { callOffId: string; callOffNumber: string; date: string } | null = null;
  let writeDeclared = false;
  let previousDeclared: DeclaredFigures | null = null;
  let previousRefs: ShipmentReferences | null = null;
  if (input.deliveryChoice === 'existing') {
    const delivery = await getDelivery(tenant, input.deliveryId ?? '');
    if (!delivery || delivery.contractId !== contract.id) {
      throw new FieldInputError('deliveryId', `Choose a delivery of contract ${contract.number}`);
    }
    deliveryId = delivery.id;
    // Declared figures the delivery already has are not written over (the two-step match compares them).
    writeDeclared = !hasDeclared(delivery.declared);
    previousDeclared = delivery.declared;
    previousRefs = delivery.references;
  } else if (input.deliveryChoice === 'new') {
    if (contract.status !== 'open') {
      throw new FieldInputError('deliveryChoice', `Contract ${contract.number} is closed`);
    }
    const callOffs = await listCallOffs(tenant, { contractId: contract.id });
    const callOff = input.callOffId
      ? callOffs.find((o) => o.id === input.callOffId)
      : callOffs.length === 1
        ? callOffs[0]
        : undefined;
    if (!callOff) {
      throw new FieldInputError(
        input.callOffId || callOffs.length > 1 ? 'callOffId' : 'deliveryChoice',
        input.callOffId
          ? `Choose a call-off of contract ${contract.number}`
          : callOffs.length === 0
            ? `Contract ${contract.number} has no call-off yet: add one, or pick another option`
            : 'Choose the call-off of the new delivery'
      );
    }
    deliveryId = newId('dlv');
    newDelivery = {
      callOffId: callOff.id,
      callOffNumber: callOff.number,
      date: input.deliveryDate ?? '',
    };
    writeDeclared = true;
  }

  const declared = declaredInput.parse(declaredFromInvoice(printed));
  // An existing delivery keeps the references it has; only its empty ones take the printed value.
  const filledRefs: ShipmentReferenceField[] = previousRefs
    ? SHIPMENT_REFERENCE_FIELDS.filter((f) => previousRefs?.[f] === null && printedRefs[f] !== null)
    : [];
  const refsAfter: ShipmentReferences | null = previousRefs
    ? (Object.fromEntries(
        SHIPMENT_REFERENCE_FIELDS.map((f) => [f, previousRefs?.[f] ?? printedRefs[f]])
      ) as ShipmentReferences)
    : null;
  const declaredWrites =
    deliveryId && writeDeclared
      ? [
          ...(await declaredStatements(
            tenant,
            { id: deliveryId, contractId: contract.id },
            declared,
            postingDate,
            await getUnitSettings(tenant)
          )),
          declaredAudit(tenant, deliveryId, declared, previousDeclared),
        ]
      : [];

  // Where Laimon proposed to link it, for the audit row (reads only).
  const refs = referencesFromDraft(draft.kind, draft.fields);
  const proposal = refs ? await proposeLinks(tenant, refs) : null;

  const id = newId('inv');
  const externalNumber = input.externalNumber ?? draft.fields.invoiceNumber?.value?.trim() ?? null;
  const currency =
    input.currency ?? draft.fields.currency?.value?.trim().toUpperCase() ?? contract.currency;
  const due = dueDateOf(input.dueDate, input.invoiceDate, contract.paymentDaysProvisional);
  const { nwwKg, ndwKg } = weightsInKg(printed);
  const { metalsTotal, chargesTotal } = printedTotals(printed);
  const invoicedPct = read.provisionalPct ?? contract.provisionalPct;
  const source = printedSource(externalNumber);

  const statements: Statement[] = [claimDraftStatement(tenant, draftId, id)];
  if (newDelivery) {
    statements.push(
      sql(
        `INSERT INTO deliveries (id, organisation_id, contract_id, call_off_id, number, delivery_date,
                                 container_type, posting_date, created_by, bl_number, bl_date, vessel,
                                 shipment_number, place_of_loading)
         SELECT $1, $2, $3, $4, $5 || '/' || (COUNT(*) + 1)::text, $6, NULL, $7, $8, $9, $10, $11, $12, $13
           FROM deliveries WHERE organisation_id = $2 AND call_off_id = $4`,
        deliveryId,
        org,
        contract.id,
        newDelivery.callOffId,
        newDelivery.callOffNumber,
        newDelivery.date,
        postingDate,
        tenant.userId,
        ...referenceValues(printedRefs)
      ),
      auditStatement({
        organisationId: org,
        userId: tenant.userId,
        action: 'delivery.created',
        objectType: 'delivery',
        objectId: deliveryId ?? '',
        details: {
          callOffId: newDelivery.callOffId,
          fromInvoiceDraft: draftId,
          references: printedRefs,
        },
      })
    );
  } else if (deliveryId && refsAfter && filledRefs.length > 0) {
    statements.push(
      sql(
        `UPDATE deliveries SET bl_number = $3, bl_date = $4, vessel = $5, shipment_number = $6,
                               place_of_loading = $7
          WHERE organisation_id = $1 AND id = $2`,
        org,
        deliveryId,
        ...referenceValues(refsAfter)
      ),
      auditStatement({
        organisationId: org,
        userId: tenant.userId,
        action: 'delivery.references_changed',
        objectType: 'delivery',
        objectId: deliveryId,
        details: {
          changed: filledRefs,
          before: previousRefs ?? NO_SHIPMENT_REFERENCES,
          after: refsAfter,
          fromInvoiceDraft: draftId,
        },
      })
    );
  }
  statements.push(...declaredWrites);
  statements.push(
    sql(
      `INSERT INTO invoices (id, organisation_id, contract_id, delivery_id, number, external_number, kind,
                             invoice_date, currency, nww_kg, ndw_kg, fixed_costs, freight_reimbursement,
                             metals_total, charges_total, total, invoiced_pct, provisional_paid, amount_due,
                             posting_date, created_by, settles_invoice_id, other_conditions_total,
                             figures_source, due_date, due_date_source, pricing_month, seller, bill_to,
                             attention, material_text, origin_text, incoterm_text, contract_reference,
                             contract_reference_label, payment_reference, printed_total_wmt,
                             printed_moisture_pct, printed_dmt)
       SELECT $1, $2, $3, $4, $5 || lpad((COALESCE(MAX(substr(i.number, 3)::int), 0) + 1)::text, 6, '0'),
              $6, 'provisional', $7, $8, $9, $10, 0, 0, $11, $12, $13, $14, 0, $15, $16, $17, NULL, 0,
              'printed', $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33
         FROM invoices i JOIN contracts c ON c.id = i.contract_id
        WHERE i.organisation_id = $2 AND c.direction = $18`,
      id,
      org,
      contract.id,
      deliveryId,
      contract.direction === 'purchase' ? 'PI' : 'SI',
      externalNumber,
      input.invoiceDate,
      currency,
      nwwKg,
      ndwKg,
      metalsTotal,
      chargesTotal,
      read.totalValue,
      invoicedPct,
      read.provisionalAmountDue,
      postingDate,
      tenant.userId,
      contract.direction,
      due.dueDate,
      due.source,
      printed.pricingMonth,
      printed.seller,
      printed.billTo,
      printed.attention,
      printed.material,
      printed.countryOfOrigin,
      printed.incoterm,
      printed.contractReference,
      printed.contractReferenceLabel,
      printed.paymentReference,
      printed.totalWmt,
      printed.moisturePct,
      printed.dmt
    ),
    ...printedLineStatements(tenant, id, printed)
  );
  statements.push(
    ...printedProvenance(tenant, id, printed, source, {
      nwwKg,
      ndwKg,
      total: read.totalValue ?? '',
      amountDue: read.provisionalAmountDue ?? '',
      invoicedPct,
      invoicedPctPrinted: read.provisionalPct !== null,
      due,
      invoiceDate: input.invoiceDate,
      paymentDays: contract.paymentDaysProvisional,
    })
  );
  const created = [
    { objectType: 'invoice', objectId: id },
    ...(newDelivery && deliveryId ? [{ objectType: 'delivery', objectId: deliveryId }] : []),
  ];
  const proposedContract = proposal?.status === 'proposed' ? proposal.contract.id : null;
  const proposedDelivery = proposal?.status === 'proposed' ? (proposal.delivery?.id ?? null) : null;
  const details = {
    changedFields: [
      ...(externalNumber !== (draft.fields.invoiceNumber?.value ?? null) ? ['externalNumber'] : []),
      ...(input.invoiceDate !== (draft.fields.invoiceDate?.value ?? null) ? ['invoiceDate'] : []),
      ...((input.dueDate ?? null) !== (draft.fields.dueDate?.value ?? null) ? ['dueDate'] : []),
    ],
    link: {
      laimon: {
        status: proposal?.status ?? null,
        contractId: proposedContract,
        deliveryId: proposedDelivery,
        reasons: proposal?.reasons ?? [],
        shipment: proposal?.shipment ?? null,
      },
      confirmed: { contractId: contract.id, deliveryId, deliveryChoice: input.deliveryChoice },
      agreed: proposedContract === contract.id && proposedDelivery === deliveryId,
    },
    declared: deliveryId ? (writeDeclared ? 'written' : 'kept') : null,
    references: newDelivery ? 'written' : deliveryId ? { filled: filledRefs } : null,
    dueDateSource: due.source,
  };
  statements.push(
    auditStatement({
      organisationId: org,
      userId: tenant.userId,
      action: 'invoice.created',
      objectType: 'invoice',
      objectId: id,
      details: {
        contractId: contract.id,
        kind: 'provisional',
        figures: 'printed',
        deliveryId,
        deliveryChoice: input.deliveryChoice,
      },
    }),
    ...finishDraftStatements(
      tenant,
      draft,
      { objectType: 'invoice', objectId: id },
      created,
      details
    )
  );

  try {
    await tenant.db.batch(statements);
  } catch (error) {
    // Nothing was written. A second confirmation that got there first is not a failure.
    const now = await tenant.db
      .first<{ status: string; objectId: string | null; contractId: string | null }>(
        `SELECT d.status, d.object_id AS "objectId",
                (SELECT i.contract_id FROM invoices i WHERE i.organisation_id = d.organisation_id
                    AND i.id = d.object_id) AS "contractId"
           FROM extraction_drafts d WHERE d.organisation_id = $1 AND d.id = $2`,
        [org, draftId]
      )
      .catch(() => null);
    if (now?.status === 'confirmed' && now.objectId && now.contractId) {
      return alreadyConfirmed(now.objectId, now.contractId);
    }
    throw new InvoiceConfirmNotSavedError(error);
  }
  // Declared contained metal of a delivery without lots counts in the exposure (as createDelivery does).
  if (declaredWrites.length > 0) await hedgeContract(tenant, contract.id);
  return { objectType: 'invoice', objectId: id, contractId: contract.id, created, details };
}

function alreadyConfirmed(invoiceId: string, contractId: string) {
  return {
    objectType: 'invoice' as const,
    objectId: invoiceId,
    contractId,
    created: [],
    details: {},
    alreadyConfirmed: true,
  };
}

/** The rows of the printed lines: weights, contained metals, metal price lines, charges. */
function printedLineStatements(tenant: Tenant, invoiceId: string, p: PrintedInvoice): Statement[] {
  const org = tenant.organisationId;
  return [
    ...p.weightLines.map((l, n) =>
      sql(
        `INSERT INTO invoice_weight_lines (id, organisation_id, invoice_id, container_type, unit, wet_weight, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        newId('iwl'),
        org,
        invoiceId,
        l.containerType,
        l.unit,
        l.wetWeight,
        n
      )
    ),
    ...p.containedMetals.map((m, n) =>
      sql(
        `INSERT INTO invoice_contained_metals (id, organisation_id, invoice_id, element, grade_pct, quantity, unit, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        newId('icm'),
        org,
        invoiceId,
        m.element,
        m.gradePct,
        m.quantity,
        m.unit,
        n
      )
    ),
    ...p.priceLines.map((l, n) =>
      sql(
        `INSERT INTO invoice_price_lines (id, organisation_id, invoice_id, metal, price_unit, unit_price, payable_pct, payable_amount, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        newId('ipl'),
        org,
        invoiceId,
        l.metal,
        l.priceUnit,
        l.unitPrice,
        l.payablePct,
        l.payableAmount,
        n
      )
    ),
    ...p.charges.map((c, n) =>
      sql(
        `INSERT INTO invoice_printed_charges (id, organisation_id, invoice_id, code, name, unit_basis, rate, amount, on_final, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        newId('ipc'),
        org,
        invoiceId,
        c.code,
        c.name,
        c.unitBasis,
        c.rate,
        c.amount,
        c.onFinal,
        n
      )
    ),
  ];
}

/** Provenance of every figure the invoice shows: as printed, or the exact rule that turned it into kg / a date. */
function printedProvenance(
  tenant: Tenant,
  invoiceId: string,
  p: PrintedInvoice,
  source: string,
  f: {
    nwwKg: string | null;
    ndwKg: string | null;
    total: string;
    amountDue: string;
    invoicedPct: string;
    invoicedPctPrinted: boolean;
    due: { dueDate: string | null; source: 'printed' | 'payment_days' | null };
    invoiceDate: string;
    paymentDays: number | null;
  }
): Statement[] {
  const base = { objectType: 'invoice', objectId: invoiceId } as const;
  const asPrinted = (field: string, value: string, trigger: 'quantity' | 'pricing_conditions') =>
    provenanceStatement(tenant, {
      ...base,
      field,
      value,
      trigger,
      mode: 'manual',
      formula: 'as printed on the invoice',
      inputs: [{ name: field, value, source }],
    });
  const out: Statement[] = [];
  for (const [field, kg, printed, label] of [
    ['nwwKg', f.nwwKg, p.totalWmt, 'total wet weight (WMT)'],
    ['ndwKg', f.ndwKg, p.dmt, 'dry weight (DMT)'],
  ] as const) {
    if (kg !== null && printed !== null) {
      out.push(
        provenanceStatement(tenant, {
          ...base,
          field,
          value: kg,
          trigger: 'quantity',
          mode: 'automatic',
          formula: `${label} printed on the invoice × 1000`,
          inputs: [{ name: label, value: printed, source }],
        })
      );
    }
  }
  for (const l of p.priceLines) {
    out.push(
      provenanceStatement(tenant, {
        ...base,
        field: `amount:${l.metal}`,
        value: l.payableAmount,
        trigger: 'market',
        mode: 'manual',
        formula: 'as printed on the invoice',
        inputs: [
          { name: 'unit price', value: l.unitPrice, source: l.priceUnit },
          { name: 'payable %', value: l.payablePct },
          { name: 'payable amount', value: l.payableAmount, source },
        ],
      })
    );
  }
  for (const c of p.charges) {
    if (c.amount === null) continue;
    out.push(
      provenanceStatement(tenant, {
        ...base,
        field: `charge:${c.code}`,
        value: c.amount,
        trigger: 'pricing_conditions',
        mode: 'manual',
        formula: 'as printed on the invoice (negative = deducted)',
        inputs: [
          { name: c.name, value: c.amount, source },
          ...(c.rate ? [{ name: 'rate', value: c.rate, source: c.unitBasis ?? '' }] : []),
        ],
      })
    );
  }
  out.push(
    asPrinted('total', f.total, 'pricing_conditions'),
    provenanceStatement(tenant, {
      ...base,
      field: 'amountDue',
      value: f.amountDue,
      trigger: 'pricing_conditions',
      mode: 'manual',
      formula: 'as printed on the invoice',
      inputs: [
        { name: 'provisional amount due', value: f.amountDue, source },
        {
          name: 'invoiced %',
          value: f.invoicedPct,
          source: f.invoicedPctPrinted ? source : 'contract provisional %',
        },
      ],
    })
  );
  if (f.due.dueDate) {
    out.push(
      f.due.source === 'payment_days'
        ? provenanceStatement(tenant, {
            ...base,
            field: 'dueDate',
            value: f.due.dueDate,
            trigger: 'pricing_conditions',
            mode: 'automatic',
            formula: 'invoice date + payment days (provisional invoice)',
            inputs: [
              { name: 'invoice date', value: f.invoiceDate, source },
              {
                name: 'payment days (provisional)',
                value: String(f.paymentDays ?? ''),
                source: 'contract',
              },
            ],
          })
        : provenanceStatement(tenant, {
            ...base,
            field: 'dueDate',
            value: f.due.dueDate,
            trigger: 'manual',
            mode: 'manual',
            formula: 'as printed on the invoice',
            inputs: [{ name: 'due date', value: f.due.dueDate, source }],
          })
    );
  }
  return out;
}
