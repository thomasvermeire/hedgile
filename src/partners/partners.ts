import { z } from 'zod';

/** Vendors and customers are business partners of one table, told apart by role. */
export const partnerRoles = ['vendor', 'customer'] as const;
export type PartnerRole = (typeof partnerRoles)[number];

export const partnerRoleLabels: Record<PartnerRole, { singular: string; plural: string }> = {
  vendor: { singular: 'vendor', plural: 'Vendors' },
  customer: { singular: 'customer', plural: 'Customers' },
};

/** The first letter of a partner number: V000001 for vendors, C000001 for customers. */
export const partnerNumberPrefix: Record<PartnerRole, string> = { vendor: 'V', customer: 'C' };

export interface Partner {
  /** Stable id (`bp_...`) that contracts reference. */
  id: string;
  role: PartnerRole;
  /** Readable number such as V000001, unique per organisation and role. */
  number: string;
  name: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  postalCode: string | null;
  country: string | null;
  contactPerson: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  vatNumber: string | null;
}

const optionalText = z
  .string()
  .trim()
  .max(200)
  .optional()
  .transform((v) => (v ? v : null));

export const partnerRoleSchema = z.enum(partnerRoles, { error: 'Choose vendor or customer' });

/** What a partner form sends; the number is generated. */
export const partnerInput = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(200),
  addressLine1: optionalText,
  addressLine2: optionalText,
  city: optionalText,
  postalCode: optionalText,
  country: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || /^[A-Z]{2}$/.test(v), 'Use a two-letter country code, e.g. CH'),
  contactPerson: optionalText,
  contactEmail: optionalText.refine(
    (v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    'Enter a valid email address'
  ),
  contactPhone: optionalText,
  vatNumber: optionalText,
});
export type PartnerInput = z.infer<typeof partnerInput>;

/** One-line address for cards, in reading order. */
export function partnerAddress(p: Partner): string {
  const cityLine = [p.postalCode, p.city].filter(Boolean).join(' ');
  return [p.addressLine1, p.addressLine2, cityLine, p.country].filter(Boolean).join(', ');
}
