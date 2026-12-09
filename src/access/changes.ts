/** Browser-safe shapes for Settings > Recent changes (read from the append-only `audit_log`). */

/** Whether the change was about who may do what, or about an admin-only setting. */
export type ChangeKind = 'access' | 'setting';

export interface RecentChange {
  id: string;
  kind: ChangeKind;
  /** The audit action, e.g. `membership.role_changed`. */
  action: string;
  /** What changed, in words: "Role of ann@x.test", "Three-way match tolerance". */
  subject: string;
  /** The value before; null when there was none (a new invitation). */
  before: string | null;
  after: string | null;
  /** Who made the change: their name, else email; null for the system. */
  who: string | null;
  /** ISO time. */
  at: string;
}

export interface RecentChangesView {
  changes: RecentChange[];
}

/** The audit actions listed as role, access and admin-setting changes. */
export const accessActions = [
  'membership.invited',
  'membership.claimed',
  'membership.bootstrap_admin',
  'membership.role_changed',
  'membership.removed',
  'membership.invitation_withdrawn',
  'user.disabled',
  'user.enabled',
] as const;

export const settingActions = [
  'parameter.changed',
  'organisation.test_mode_changed',
  'organisation.updated',
  'company.reporting_currency_set',
  'demo.reset',
] as const;

export const changeActions: readonly string[] = [...accessActions, ...settingActions];

export function changeKind(action: string): ChangeKind {
  return (accessActions as readonly string[]).includes(action) ? 'access' : 'setting';
}

function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function roleLabel(value: unknown): string | null {
  const role = text(value);
  if (role === 'admin') return 'Admin';
  if (role === 'user') return 'Member';
  return role;
}

function onOff(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  return value === true ? 'On' : 'Off';
}

type Details = Record<string, unknown>;

/**
 * Words for one audit row: what changed, the value before and the value after. `parameterLabel`
 * names a parameter key (the registry lives server side).
 */
export function describeChange(
  action: string,
  details: Details | null,
  parameterLabel: (key: string) => string
): { subject: string; before: string | null; after: string | null } {
  const d = details ?? {};
  const email = text(d.email) ?? 'a member';
  switch (action) {
    case 'membership.invited':
      return {
        subject: `Invitation of ${email}`,
        before: null,
        after: `Invited as ${roleLabel(d.role)}`,
      };
    case 'membership.claimed':
      return {
        subject: `Invitation of ${email}`,
        before: 'Invited',
        after: 'Signed in with LaimonID',
      };
    case 'membership.bootstrap_admin':
      return {
        subject: `Access of ${email}`,
        before: null,
        after: 'Admin (configured, BOOTSTRAP_ADMIN_EMAIL)',
      };
    case 'membership.role_changed':
      return {
        subject: `Role of ${email}`,
        before: roleLabel(d.previousRole),
        after: roleLabel(d.role),
      };
    case 'membership.removed':
      return { subject: `Access of ${email}`, before: roleLabel(d.role), after: 'Removed' };
    case 'membership.invitation_withdrawn':
      return { subject: `Invitation of ${email}`, before: roleLabel(d.role), after: 'Withdrawn' };
    case 'user.disabled':
      return { subject: `Access of ${email}`, before: 'Enabled', after: 'Disabled' };
    case 'user.enabled':
      return { subject: `Access of ${email}`, before: 'Disabled', after: 'Enabled' };
    case 'parameter.changed': {
      const key = text(d.key) ?? 'parameter';
      return { subject: parameterLabel(key), before: text(d.oldValue), after: text(d.newValue) };
    }
    case 'organisation.test_mode_changed':
      return { subject: 'Test mode', before: onOff(d.previousTestMode), after: onOff(d.testMode) };
    case 'organisation.updated': {
      const previous = (d.previous ?? null) as Details | null;
      const line = (name: unknown, currency: unknown) =>
        name === undefined ? null : `${text(name)} (${text(currency)})`;
      return {
        subject: 'Organisation name and base currency',
        before: previous ? line(previous.name, previous.baseCurrency) : null,
        after: line(d.name, d.baseCurrency),
      };
    }
    case 'company.reporting_currency_set':
      return {
        subject: 'Reporting currency of a company',
        before: text(d.from),
        after: text(d.to),
      };
    case 'demo.reset':
      return { subject: 'Demo data reset', before: null, after: 'Back to the demo start state' };
    default:
      return { subject: action, before: null, after: null };
  }
}
