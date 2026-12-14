/**
 * Assisted linking: Laimon proposes the contract, delivery and (for a final invoice) the provisional
 * invoice a document belongs to, from the references printed on it, and says why. When it is not sure
 * it asks, and lists what is open. Reading only: a link is written when the user confirms the draft
 * (see src/laimon/confirm.server.ts). One service for provisional invoices, certificates and final
 * invoices.
 */
import {
  referencesSelect,
  withReferences,
  type ReferenceColumns,
} from '../deliveries/deliveries.server.js';
import {
  matchShipment,
  printedReferences,
  referencesText,
  type ShipmentMatch,
} from '../deliveries/references.js';
import { matchPartner, nameScore } from '../laimon/partner-match.server.js';
import { getPartner, listPartners } from '../partners/partners.server.js';
import type { Tenant } from '../tenancy/tenant.js';
import type {
  ContractRef,
  DeliveryRef,
  InvoiceRef,
  LinkQuestion,
  LinkReferences,
  LinkResult,
  PartnerResolution,
} from './linking.js';

const contractSelect = `c.id, c.number, c.external_number AS "externalNumber",
  c.our_reference AS "ourReference", c.counterparty_reference AS "counterpartyReference", c.partner_id AS "partnerId",
  p.name AS "partnerName", c.status`;
const contractFrom = `contracts c JOIN business_partners p ON p.id = c.partner_id AND p.organisation_id = c.organisation_id`;

const deliverySelect = `d.id, d.number, d.contract_id AS "contractId", c.number AS "contractNumber",
  d.delivery_date AS "deliveryDate", ${referencesSelect('d')}`;

type DeliveryRow = Omit<DeliveryRef, 'references'> & ReferenceColumns;
const deliveryRefOf = (row: DeliveryRow): DeliveryRef => withReferences(row);

const invoiceSelect = `i.id, i.number, i.external_number AS "externalNumber", i.contract_id AS "contractId",
  i.delivery_id AS "deliveryId", trim_scale(i.amount_due)::text AS "amountDue", i.currency`;

/** References compare without case or surrounding spaces. */
export function normaliseReference(reference: string | null | undefined): string | null {
  const text = reference?.trim().toUpperCase();
  return text ? text : null;
}

/** The organisation's open contracts, optionally those of some partners. */
export async function listOpenContracts(
  tenant: Tenant,
  partnerIds: string[] | null = null
): Promise<ContractRef[]> {
  return tenant.db.query<ContractRef>(
    `SELECT ${contractSelect} FROM ${contractFrom}
      WHERE c.organisation_id = $1 AND c.status = 'open' AND ($2::text[] IS NULL OR c.partner_id = ANY($2::text[]))
      ORDER BY c.number`,
    [tenant.organisationId, partnerIds]
  );
}

/**
 * Deliveries still open: of an open contract and not yet invoiced finally. Narrowed to a contract or
 * to the contracts of some partners.
 */
export async function listOpenDeliveries(
  tenant: Tenant,
  filter: { contractId?: string; partnerIds?: string[] | null } = {}
): Promise<DeliveryRef[]> {
  const rows = await tenant.db.query<DeliveryRow>(
    `SELECT ${deliverySelect}
       FROM deliveries d JOIN contracts c ON c.id = d.contract_id
      WHERE d.organisation_id = $1 AND c.status = 'open'
        AND ($2::text IS NULL OR d.contract_id = $2)
        AND ($3::text[] IS NULL OR c.partner_id = ANY($3::text[]))
        AND NOT EXISTS (SELECT 1 FROM invoices i
                         WHERE i.organisation_id = d.organisation_id AND i.delivery_id = d.id AND i.kind = 'final')
      ORDER BY c.number, d.number`,
    [tenant.organisationId, filter.contractId ?? null, filter.partnerIds ?? null]
  );
  return rows.map(deliveryRefOf);
}

/**
 * Provisional invoices of a contract that no final invoice settles yet, optionally of one delivery.
 * A final invoice settles the invoice it is tied to; one that is tied to none settles all provisional
 * invoices of its delivery.
 */
export async function listOpenProvisionalInvoices(
  tenant: Tenant,
  contractId: string,
  deliveryId: string | null = null
): Promise<InvoiceRef[]> {
  return tenant.db.query<InvoiceRef>(
    `SELECT ${invoiceSelect} FROM invoices i
      WHERE i.organisation_id = $1 AND i.contract_id = $2 AND i.kind = 'provisional'
        AND ($3::text IS NULL OR i.delivery_id = $3)
        AND NOT EXISTS (SELECT 1 FROM invoices f
                         WHERE f.organisation_id = i.organisation_id AND f.kind = 'final'
                           AND (f.settles_invoice_id = i.id
                                OR (f.settles_invoice_id IS NULL AND f.contract_id = i.contract_id
                                    AND f.delivery_id IS NOT DISTINCT FROM i.delivery_id)))
      ORDER BY i.number`,
    [tenant.organisationId, contractId, deliveryId]
  );
}

async function contractById(tenant: Tenant, id: string): Promise<ContractRef | null> {
  return tenant.db.first<ContractRef>(
    `SELECT ${contractSelect} FROM ${contractFrom} WHERE c.organisation_id = $1 AND c.id = $2`,
    [tenant.organisationId, id]
  );
}

async function deliveryById(tenant: Tenant, id: string): Promise<DeliveryRef | null> {
  const row = await tenant.db.first<DeliveryRow>(
    `SELECT ${deliverySelect} FROM deliveries d JOIN contracts c ON c.id = d.contract_id
      WHERE d.organisation_id = $1 AND d.id = $2`,
    [tenant.organisationId, id]
  );
  return row ? deliveryRefOf(row) : null;
}

async function invoiceById(tenant: Tenant, id: string): Promise<InvoiceRef | null> {
  return tenant.db.first<InvoiceRef>(
    `SELECT ${invoiceSelect} FROM invoices i WHERE i.organisation_id = $1 AND i.id = $2`,
    [tenant.organisationId, id]
  );
}

/** The contracts whose number, our contract number or the counterparty's number is the printed reference. */
async function contractsByReference(tenant: Tenant, reference: string): Promise<ContractRef[]> {
  return tenant.db.query<ContractRef>(
    `SELECT ${contractSelect} FROM ${contractFrom}
      WHERE c.organisation_id = $1 AND (upper(c.number) = $2 OR upper(c.external_number) = $2 OR upper(c.our_reference) = $2)
      ORDER BY c.number`,
    [tenant.organisationId, reference]
  );
}

async function deliveriesByInspectionNumber(
  tenant: Tenant,
  contractId: string,
  inspectionNumber: string
): Promise<DeliveryRef[]> {
  const rows = await tenant.db.query<DeliveryRow>(
    `SELECT DISTINCT ${deliverySelect}
       FROM inspection_lots i JOIN deliveries d ON d.id = i.delivery_id JOIN contracts c ON c.id = d.contract_id
      WHERE i.organisation_id = $1 AND i.contract_id = $2 AND upper(i.external_number) = $3`,
    [tenant.organisationId, contractId, inspectionNumber]
  );
  return rows.map(deliveryRefOf);
}

async function resolvePartner(tenant: Tenant, refs: LinkReferences): Promise<PartnerResolution> {
  if (refs.partnerId) {
    const partner = await getPartner(tenant, refs.partnerId);
    return partner ? { status: 'matched', partner } : { status: 'unknown' };
  }
  if (!refs.partnerName?.trim()) return { status: 'unknown' };
  const match = await matchPartner(tenant, 'vendor', { name: refs.partnerName });
  if (match.status === 'matched') return { status: 'matched', partner: match.partner };
  if (match.status === 'ambiguous') return { status: 'ambiguous', candidates: match.candidates };
  return { status: 'unknown' };
}

function partnerIdsOf(partner: PartnerResolution): string[] | null {
  if (partner.status === 'matched') return [partner.partner.id];
  if (partner.status === 'ambiguous') return partner.candidates.map((p) => p.id);
  return null;
}

const describeContract = (c: ContractRef): string =>
  `${c.number} (${c.partnerName}${c.externalNumber ? `, ${c.externalNumber}` : ''})`;

interface Context {
  tenant: Tenant;
  refs: LinkReferences;
  partner: PartnerResolution;
  reasons: string[];
  /** How the printed shipment references met the open deliveries (set by resolveDelivery). */
  shipment?: ShipmentMatch | null;
}

async function ask(
  { tenant, partner, reasons, shipment }: Context,
  asking: LinkQuestion['asking'],
  question: string,
  settled: {
    contract?: ContractRef | null;
    delivery?: DeliveryRef | null;
    provisionals?: InvoiceRef[];
  } = {}
): Promise<LinkQuestion> {
  const contract = settled.contract ?? null;
  const partnerIds = contract ? [contract.partnerId] : partnerIdsOf(partner);
  const openContracts = await listOpenContracts(tenant, partnerIds);
  let openDeliveries = await listOpenDeliveries(tenant, {
    ...(contract ? { contractId: contract.id } : {}),
    partnerIds: contract ? null : partnerIds,
  });
  // A contract with no open delivery: offer the open deliveries of its partner instead.
  if (contract && openDeliveries.length === 0) {
    openDeliveries = await listOpenDeliveries(tenant, { partnerIds });
  }
  return {
    status: 'ask',
    asking,
    question,
    reasons: [...reasons],
    contract,
    delivery: settled.delivery ?? null,
    partner,
    openContracts,
    openDeliveries,
    openProvisionalInvoices: settled.provisionals ?? [],
    ...(shipment ? { shipment } : {}),
  };
}

/** Step 1: which contract. A proposal needs the printed reference to match exactly one contract. */
async function resolveContract(ctx: Context): Promise<ContractRef | LinkQuestion> {
  const { tenant, refs, partner, reasons } = ctx;
  if (refs.contractId) {
    const chosen = await contractById(tenant, refs.contractId);
    if (chosen) {
      reasons.push(`You chose contract ${describeContract(chosen)}.`);
      return chosen;
    }
    reasons.push('The contract you chose is not one of yours.');
  }
  const reference = normaliseReference(refs.contractReference);
  if (!reference) {
    reasons.push('The document names no contract reference.');
    return ask(
      ctx,
      partner.status === 'matched' ? 'contract' : 'partner',
      partner.status === 'matched'
        ? `Which contract of ${partner.partner.name} is this document for?`
        : 'Which partner is this document from?'
    );
  }
  let found = await contractsByReference(tenant, reference);
  if (found.length === 0) {
    reasons.push(`No contract has the reference ${refs.contractReference?.trim()}.`);
    return ask(
      ctx,
      partner.status === 'matched' ? 'contract' : 'partner',
      partner.status === 'matched'
        ? `Reference ${refs.contractReference?.trim()} is unknown. Which contract of ${partner.partner.name} is this document for?`
        : `Reference ${refs.contractReference?.trim()} is unknown. Which partner is this document from?`
    );
  }
  const counterparty = normaliseReference(refs.counterpartyReference);
  if (counterparty) {
    const agreeing = found.filter(
      (c) =>
        !c.counterpartyReference || normaliseReference(c.counterpartyReference) === counterparty
    );
    if (agreeing.length === 0) {
      reasons.push(
        `Reference ${refs.contractReference?.trim()} is contract ${found.map((c) => c.number).join(', ')}, but its counterparty reference is not ${refs.counterpartyReference?.trim()}.`
      );
      return ask(
        ctx,
        'contract',
        'The references on this document disagree. Which contract is it for?'
      );
    }
    found = agreeing;
  }
  const partnerIds = partnerIdsOf(partner);
  if (partnerIds) {
    const agreeing = found.filter((c) => partnerIds.includes(c.partnerId));
    if (agreeing.length === 0) {
      reasons.push(
        `Reference ${refs.contractReference?.trim()} is contract ${found.map((c) => c.number).join(', ')}, which is not with ${refs.partnerName ?? 'the partner you chose'}.`
      );
      return ask(
        ctx,
        'contract',
        'The references on this document disagree. Which contract is it for?'
      );
    }
    found = agreeing;
  }
  if (found.length > 1) {
    reasons.push(
      `Reference ${refs.contractReference?.trim()} fits several contracts: ${found.map((c) => c.number).join(', ')}.`
    );
    return ask(ctx, 'contract', 'Several contracts fit. Which one is this document for?');
  }
  const contract = found[0]!;
  const via =
    normaliseReference(contract.ourReference) === reference
      ? `is our contract number of contract ${contract.number}`
      : normaliseReference(contract.externalNumber) === reference
        ? `is the counterparty's number of contract ${contract.number}`
        : `is the number of contract ${contract.number}`;
  reasons.push(`Reference ${refs.contractReference?.trim()} ${via} with ${contract.partnerName}.`);
  if (counterparty && normaliseReference(contract.counterpartyReference) === counterparty) {
    reasons.push(`Their reference ${refs.counterpartyReference?.trim()} matches the contract.`);
  }
  if (partnerIds) reasons.push(`${contract.partnerName} is the partner named on the document.`);
  return contract;
}

/** Step 2: which delivery of the contract; null when the contract has none open (and none is needed). */
async function resolveDelivery(
  ctx: Context,
  contract: ContractRef,
  needed: boolean
): Promise<DeliveryRef | null | LinkQuestion> {
  const { tenant, refs, reasons } = ctx;
  if (refs.deliveryId) {
    const chosen = await deliveryById(tenant, refs.deliveryId);
    if (chosen && chosen.contractId === contract.id) {
      reasons.push(`You chose delivery ${chosen.number}.`);
      return chosen;
    }
    reasons.push('The delivery you chose is not a delivery of this contract.');
  }
  const open = await listOpenDeliveries(tenant, { contractId: contract.id });
  const inspection = normaliseReference(refs.inspectionNumber);
  if (inspection) {
    const inspected = (await deliveriesByInspectionNumber(tenant, contract.id, inspection)).filter(
      (d) => open.some((o) => o.id === d.id)
    );
    if (inspected.length === 1) {
      reasons.push(
        `Inspection ${refs.inspectionNumber?.trim()} is on delivery ${inspected[0]!.number}.`
      );
      return inspected[0]!;
    }
  }
  const named = normaliseReference(refs.deliveryReference);
  if (named) {
    const byNumber = open.filter((d) => d.number.toUpperCase() === named);
    if (byNumber.length === 1) {
      reasons.push(`The document names delivery ${byNumber[0]!.number}.`);
      return byNumber[0]!;
    }
  }
  // Shipment references the document prints (B/L number, shipment number, vessel): the one open
  // delivery that shares one is proposed, naming what matched; none or several leave it to the person.
  const printed = printedReferences(refs.shipment);
  if (printed.length > 0 && open.length > 0) {
    const shipment = matchShipment(printed, open);
    ctx.shipment = shipment;
    const [only] = shipment.candidates;
    if (shipment.candidates.length === 1 && only) {
      const delivery = open.find((d) => d.id === only.deliveryId)!;
      reasons.push(
        `The ${referencesText(only.fields)} printed on the document ${only.fields.length === 1 ? 'is' : 'are'} on delivery ${delivery.number}.`
      );
      return delivery;
    }
    reasons.push(
      shipment.candidates.length > 1
        ? `The ${referencesText(printed)} printed on the document ${printed.length === 1 ? 'fits' : 'fit'} several deliveries of contract ${contract.number}: ${shipment.candidates.map((c) => `${c.deliveryNumber} (${c.fields.map((f) => f.label).join(', ')})`).join(', ')}.`
        : `No open delivery of contract ${contract.number} has the ${referencesText(printed)} printed on the document.`
    );
    return ask(
      ctx,
      'delivery',
      `Which delivery of contract ${contract.number} is this document for?`,
      { contract }
    );
  }
  if (open.length === 1) {
    reasons.push(
      `Delivery ${open[0]!.number} is the only open delivery of contract ${contract.number}.`
    );
    return open[0]!;
  }
  if (open.length === 0) {
    if (!needed) {
      reasons.push(`Contract ${contract.number} has no open delivery.`);
      return null;
    }
    reasons.push(`Contract ${contract.number} has no open delivery.`);
  } else {
    reasons.push(
      `Contract ${contract.number} has ${open.length} open deliveries and the document does not say which.`
    );
  }
  return ask(
    ctx,
    'delivery',
    `Which delivery of contract ${contract.number} is this document for?`,
    {
      contract,
    }
  );
}

/** Step 3 (final invoices): the provisional invoice it settles. */
async function resolveProvisional(
  ctx: Context,
  contract: ContractRef,
  delivery: DeliveryRef | null
): Promise<InvoiceRef | null | LinkQuestion> {
  const { tenant, refs, reasons } = ctx;
  if (refs.settlesInvoiceId) {
    const chosen = await invoiceById(tenant, refs.settlesInvoiceId);
    if (chosen && chosen.contractId === contract.id) {
      reasons.push(`You chose provisional invoice ${chosen.externalNumber ?? chosen.number}.`);
      return chosen;
    }
    reasons.push('The provisional invoice you chose is not an invoice of this contract.');
  }
  const open = await listOpenProvisionalInvoices(tenant, contract.id, delivery?.id ?? null);
  const named = normaliseReference(refs.settlesReference);
  if (named) {
    const byNumber = open.filter(
      (i) => normaliseReference(i.externalNumber) === named || i.number.toUpperCase() === named
    );
    if (byNumber.length === 1) {
      reasons.push(
        `The document names provisional invoice ${refs.settlesReference?.trim()}, which is ${byNumber[0]!.number}.`
      );
      return byNumber[0]!;
    }
    reasons.push(
      `No open provisional invoice of this contract is ${refs.settlesReference?.trim()}.`
    );
  }
  if (!named && open.length === 1) {
    reasons.push(
      `${open[0]!.externalNumber ?? open[0]!.number} is the only provisional invoice still open on this ${delivery ? 'delivery' : 'contract'}.`
    );
    return open[0]!;
  }
  if (open.length === 0 && !named) {
    reasons.push('There is no provisional invoice left open to settle.');
    return null;
  }
  return ask(
    ctx,
    'provisional_invoice',
    'Which provisional invoice does this final invoice settle?',
    {
      contract,
      delivery,
      provisionals: open,
    }
  );
}

/**
 * Link a document to what it belongs to. Returns a proposal with its reasons when the references leave
 * no doubt, otherwise the question to ask the user and what is open to choose from. Reads only.
 */
export async function proposeLinks(tenant: Tenant, refs: LinkReferences): Promise<LinkResult> {
  const partner = await resolvePartner(tenant, refs);
  const reasons: string[] = [];
  const ctx: Context = { tenant, refs, partner, reasons };

  // A certificate is addressed to us: the client must be this organisation.
  if (refs.clientName?.trim()) {
    if (nameScore(refs.clientName, tenant.organisationName) > 0) {
      reasons.push(`Client ${refs.clientName.trim()} is ${tenant.organisationName}.`);
    } else {
      reasons.push(
        `The document is addressed to ${refs.clientName.trim()}, not to ${tenant.organisationName}.`
      );
      return ask(
        { ...ctx, partner: { status: 'unknown' } },
        'contract',
        `This document is addressed to ${refs.clientName.trim()}. Is it for one of your contracts?`
      );
    }
  }

  const contract = await resolveContract(ctx);
  if ('asking' in contract) return contract;

  if (refs.kind === 'purchase_contract') {
    return { status: 'proposed', contract, delivery: null, settles: null, reasons };
  }

  // A final invoice that names its provisional invoice is on that invoice's delivery.
  let settles: InvoiceRef | null = null;
  let delivery: DeliveryRef | null = null;
  if (refs.kind === 'final_invoice' && (refs.settlesReference?.trim() || refs.settlesInvoiceId)) {
    const provisional = await resolveProvisional(ctx, contract, null);
    if (provisional && 'asking' in provisional) return provisional;
    settles = provisional;
    if (settles?.deliveryId) {
      delivery = await deliveryById(tenant, settles.deliveryId);
      if (delivery) reasons.push(`That invoice is on delivery ${delivery.number}.`);
    }
  } else {
    const resolved = await resolveDelivery(
      ctx,
      contract,
      refs.kind !== 'final_invoice' &&
        refs.kind !== 'proforma_invoice' &&
        refs.kind !== 'provisional_invoice'
    );
    if (resolved && 'asking' in resolved) return resolved;
    delivery = resolved;
    if (refs.kind === 'final_invoice') {
      const provisional = await resolveProvisional(ctx, contract, delivery);
      if (provisional && 'asking' in provisional) return provisional;
      settles = provisional;
    }
  }
  return {
    status: 'proposed',
    contract,
    delivery,
    settles,
    reasons,
    ...(ctx.shipment ? { shipment: ctx.shipment } : {}),
  };
}

/** The vendors to choose from when Laimon asks for the partner. */
export async function partnerChoices(tenant: Tenant) {
  return listPartners(tenant, { role: 'vendor' });
}
