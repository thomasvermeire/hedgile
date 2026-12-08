/** Browser-safe shapes for Settings > Access. */
export type MemberRole = 'admin' | 'user';

/**
 * How a person got access. Only the two paths that exist today: an admin's invitation, and the
 * admin named in the deployment configuration (`BOOTSTRAP_ADMIN_EMAIL`).
 */
export type AccessSource = 'invitation' | 'configured';

export const accessSourceLabels: Record<AccessSource, string> = {
  invitation: 'Invitation',
  configured: 'Configured admin (BOOTSTRAP_ADMIN_EMAIL)',
};

/** Someone who has signed in with LaimonID and belongs to the organisation. */
export interface AccessPerson {
  membershipId: string;
  userId: string;
  email: string;
  name: string | null;
  role: MemberRole;
  source: AccessSource;
  /** ISO time of the last request or sign-in; null when never seen. */
  lastSeenAt: string | null;
  /** An admin switched this person off: refused on every request until enabled again. */
  disabled: boolean;
  /** The admin named in deployment configuration: shown "set in configuration", buttons disabled. */
  configured: boolean;
  /** The signed-in admin themselves (cannot disable themselves). */
  isYou: boolean;
}

/** Named by an admin (an invitation) and not signed in yet. */
export interface PendingMember {
  membershipId: string;
  email: string;
  role: MemberRole;
  source: AccessSource;
  invitedAt: string;
  firstName: string | null;
  lastName: string | null;
}

export interface AccessView {
  people: AccessPerson[];
  pending: PendingMember[];
  /** Who may enter at all is configuration, shown read-only. */
  configuration: { configuredAdminEmail: string | null };
}

/** "2026-12-08 14:05 UTC", or "Never" when the person has not been seen. */
export function formatLastSeen(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Never';
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
