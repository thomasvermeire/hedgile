import { z } from 'zod';

/** Browser-safe shapes and schemas for Settings > General (organisation and members). */
export type MemberRole = 'admin' | 'user';

export interface Member {
  id: string;
  email: string;
  name: string | null;
  role: MemberRole;
  /** Invited by an admin and has not signed in with LaimonID yet (no user behind the membership). */
  invited: boolean;
}

const optionalName = z
  .string()
  .trim()
  .max(100, 'Use at most 100 characters')
  .transform((v) => (v === '' ? undefined : v))
  .optional();

/** An admin invites by email and role; the invitation is claimed on the first LaimonID sign-in. */
export const inviteInput = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  role: z.enum(['admin', 'user'], { message: 'Choose a role' }).default('user'),
  firstName: optionalName,
  lastName: optionalName,
});
export type InviteInput = z.infer<typeof inviteInput>;

export const roleInput = z.object({
  role: z.enum(['admin', 'user'], { message: 'Choose a role' }),
});

export const organisationInput = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(200),
  baseCurrency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Use a three-letter currency code, e.g. USD'),
});
export type OrganisationInput = z.infer<typeof organisationInput>;

export const testModeInput = z.object({ testMode: z.boolean() });
