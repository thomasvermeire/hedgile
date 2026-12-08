/**
 * Laimon links the partner named on a document (vendor on a purchase contract, customer on a sales
 * contract) to master data, or proposes a new record. Matching only reads; a partner is created
 * by `confirmPartnerProposal`, which the user triggers after checking the proposal.
 */
import { createPartner, listPartners, partnerInput } from '../partners/partners.server.js';
import type { Partner, PartnerInput, PartnerRole } from '../partners/partners.js';
import type { Tenant } from '../tenancy/tenant.js';

/** Legal forms and filler words that do not tell two companies apart. */
const NOISE = new Set([
  'ag',
  'sa',
  'nv',
  'bv',
  'gmbh',
  'ltd',
  'limited',
  'llc',
  'inc',
  'corp',
  'co',
  'plc',
  'pte',
  'the',
  'and',
]);

export function nameTokens(name: string): string[] {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !NOISE.has(t));
}

/** 2 = same words, 1 = all words of the shorter name are in the longer ("Traxys" in "Traxys Far East Limited"), 0 = no match. */
export function nameScore(extracted: string, partnerName: string): 0 | 1 | 2 {
  const a = nameTokens(extracted);
  const b = nameTokens(partnerName);
  if (a.length === 0 || b.length === 0) return 0;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (!short.every((t) => long.includes(t))) return 0;
  return a.length === b.length ? 2 : 1;
}

export interface ExtractedPartner {
  name: string;
  /** The address as written on the document, if any. */
  address?: string | null;
  /** ISO 3166-1 alpha-2, if the document gives one. */
  country?: string | null;
}

export type PartnerMatch =
  | { status: 'matched'; partner: Partner }
  /** Several partners fit; the user picks one, nothing is linked automatically. */
  | { status: 'ambiguous'; candidates: Partner[] }
  /** No partner fits; the proposal is only a suggestion until the user confirms it. */
  | { status: 'proposed'; role: PartnerRole; proposal: PartnerInput };

export function proposePartner(extracted: ExtractedPartner): PartnerInput {
  const country = extracted.country?.trim().toUpperCase();
  return partnerInput.parse({
    name: extracted.name.trim().slice(0, 200),
    addressLine1: extracted.address?.trim().slice(0, 200) || undefined,
    country: country && /^[A-Z]{2}$/.test(country) ? country : undefined,
  });
}

/** Look the extracted partner up among this organisation's partners of that role. Writes nothing. */
export async function matchPartner(
  tenant: Tenant,
  role: PartnerRole,
  extracted: ExtractedPartner
): Promise<PartnerMatch> {
  const partners = await listPartners(tenant, { role });
  const scored = partners
    .map((partner) => ({ partner, score: nameScore(extracted.name, partner.name) }))
    .filter((s) => s.score > 0);
  const best = Math.max(0, ...scored.map((s) => s.score));
  const top = scored.filter((s) => s.score === best).map((s) => s.partner);
  if (top.length === 1) return { status: 'matched', partner: top[0]! };
  if (top.length > 1) return { status: 'ambiguous', candidates: top };
  return { status: 'proposed', role, proposal: proposePartner(extracted) };
}

/** The user confirmed the proposal (possibly edited): only now is the partner created. */
export async function confirmPartnerProposal(
  tenant: Tenant,
  role: PartnerRole,
  input: PartnerInput
): Promise<string> {
  return createPartner(tenant, role, input);
}
