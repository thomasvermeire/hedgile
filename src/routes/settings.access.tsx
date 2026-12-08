import { useState } from 'react';
import {
  data,
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
} from 'react-router';
import { accessSourceLabels, formatLastSeen, type AccessView } from '../access/access';
import { Field } from '../ui/Field';
import { PageHeader } from '../ui/PageHeader';
import { formatDate } from '../ui/format';
import { api, type FieldErrors } from '../web/api';

export const handle = { title: 'Access · Settings · Hedgile' };

export async function loader() {
  return api.get<AccessView>('/access');
}

/** What the invite action answers with: the message the admin can send themselves. */
export interface InviteResult {
  email: string;
  sent: boolean;
  message: { subject: string; text: string };
}

type ActionResult =
  | { errors: FieldErrors; id: string }
  | { errors: FieldErrors; intent: 'invite' }
  | { invited: InviteResult };

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
}

export async function action({ request }: ActionFunctionArgs): Promise<ActionResult | Response> {
  const form = await request.formData();
  const intent = form.get('intent');
  if (intent === 'invite') {
    const result = await api.post<InviteResult>('/access/invitations', {
      email: text(form, 'email'),
      firstName: text(form, 'firstName'),
      lastName: text(form, 'lastName'),
      role: text(form, 'role') || 'user',
    });
    if (!result.ok) return { errors: result.errors, intent: 'invite' };
    return { invited: { ...result.data, email: text(form, 'email').trim().toLowerCase() } };
  }
  const id = form.get('id');
  if (typeof id !== 'string') throw data('Unknown person', { status: 400 });
  const path = `/access/${encodeURIComponent(id)}`;
  let result;
  if (intent === 'revoke') result = await api.del(`/access/invitations/${encodeURIComponent(id)}`);
  else if (intent === 'role') result = await api.patch(`${path}/role`, { role: form.get('role') });
  else if (intent === 'disable') result = await api.post(`${path}/disable`);
  else if (intent === 'enable') result = await api.post(`${path}/enable`);
  else throw data('Unknown action', { status: 400 });
  if (!result.ok) return { errors: result.errors, id };
  return redirect('/settings/access');
}

export default function Access() {
  const { people, pending, configuration } = useLoaderData<typeof loader>();
  const actionData = useActionData<ActionResult>();
  const busy = useNavigation().state === 'submitting';
  const [inviting, setInviting] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const rowErrors = actionData && 'id' in actionData ? actionData : undefined;
  const inviteErrors = actionData && 'intent' in actionData ? actionData.errors : undefined;
  const invited = actionData && 'invited' in actionData ? actionData.invited : undefined;
  const dialogOpen = inviting || inviteErrors !== undefined;
  const revokeTarget = pending.find((p) => p.membershipId === revoking);
  return (
    <>
      <PageHeader
        breadcrumb={[{ label: 'Settings' }, { label: 'Access' }]}
        title="Access"
        action={
          <button
            type="button"
            className="button button--primary"
            onClick={() => setInviting(true)}
          >
            Invite person
          </button>
        }
      >
        The people of this organisation who have signed in with LaimonID. Who may enter at all is
        configuration:{' '}
        {configuration.configuredAdminEmail
          ? `the admin ${configuration.configuredAdminEmail} is set in configuration (BOOTSTRAP_ADMIN_EMAIL), everyone else needs an invitation.`
          : 'no admin is set in configuration, so everyone needs an invitation.'}
      </PageHeader>

      {invited && (
        <section className="panel-form" aria-label="Invitation message">
          <h2>{invited.email} is invited</h2>
          <p role="status">
            {invited.sent
              ? 'The email was sent.'
              : 'The email is not sent yet: Hedgile has no email provider. Copy this message and send it yourself.'}
          </p>
          <p>
            <strong>{invited.message.subject}</strong>
          </p>
          <pre className="invite-message">{invited.message.text}</pre>
          <div className="form-actions">
            <button
              type="button"
              className="button"
              onClick={() => {
                void navigator.clipboard
                  .writeText(`${invited.message.subject}\n\n${invited.message.text}`)
                  .then(() => setCopied(true));
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </section>
      )}

      {dialogOpen && (
        <div className="modal__backdrop">
          <div role="dialog" aria-modal="true" aria-labelledby="invite-title" className="modal">
            <h2 id="invite-title">Invite person</h2>
            <p className="muted">
              They sign in with LaimonID using this email address and get the role you choose.
            </p>
            <Form method="post" onSubmit={() => setInviting(false)}>
              <input type="hidden" name="intent" value="invite" />
              <Field label="Email" name="email" type="email" required error={inviteErrors?.email} />
              <Field
                label="First name (optional)"
                name="firstName"
                error={inviteErrors?.firstName}
              />
              <Field label="Last name (optional)" name="lastName" error={inviteErrors?.lastName} />
              <div className="field">
                <label htmlFor="invite-role">Role</label>
                <select id="invite-role" name="role" defaultValue="user">
                  <option value="user">Member</option>
                  <option value="admin">Admin</option>
                </select>
                {inviteErrors?.role && <p className="field__error">{inviteErrors.role}</p>}
              </div>
              <div className="form-actions">
                <button type="submit" className="button button--primary" disabled={busy}>
                  Send invitation
                </button>
                <button type="button" className="button" onClick={() => setInviting(false)}>
                  Cancel
                </button>
              </div>
            </Form>
          </div>
        </div>
      )}

      {revokeTarget && (
        <div className="modal__backdrop">
          <div role="dialog" aria-modal="true" aria-labelledby="revoke-title" className="modal">
            <h2 id="revoke-title">Revoke invitation?</h2>
            <p>{revokeTarget.email} will no longer be able to sign in with this invitation.</p>
            <Form method="post" onSubmit={() => setRevoking(null)}>
              <input type="hidden" name="intent" value="revoke" />
              <input type="hidden" name="id" value={revokeTarget.membershipId} />
              <div className="form-actions">
                <button type="submit" className="button button--primary" disabled={busy}>
                  Revoke invitation
                </button>
                <button type="button" className="button" onClick={() => setRevoking(null)}>
                  Cancel
                </button>
              </div>
            </Form>
          </div>
        </div>
      )}

      <section className="panel-form" aria-label="People">
        <h2>People</h2>
        {people.length === 0 ? (
          <p className="muted">Nobody has signed in yet.</p>
        ) : (
          <table className="access-table">
            <thead>
              <tr>
                <th>Person</th>
                <th>How they got access</th>
                <th>Role</th>
                <th>Last seen</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.membershipId}>
                  <td>
                    {p.name ?? p.email}
                    {p.disabled && <span className="badge"> Disabled</span>}
                    {p.name && <span className="muted"> · {p.email}</span>}
                  </td>
                  <td>{accessSourceLabels[p.source]}</td>
                  <td>{p.role === 'admin' ? 'Admin' : 'Member'}</td>
                  <td>{formatLastSeen(p.lastSeenAt)}</td>
                  <td>
                    {p.configured ? <span className="muted">set in configuration</span> : null}
                    <div className="access-actions">
                      <Form method="post">
                        <input type="hidden" name="intent" value="role" />
                        <input type="hidden" name="id" value={p.membershipId} />
                        <input
                          type="hidden"
                          name="role"
                          value={p.role === 'admin' ? 'user' : 'admin'}
                        />
                        <button type="submit" className="button" disabled={busy || p.configured}>
                          {p.role === 'admin' ? 'Make member' : 'Make admin'}
                        </button>
                      </Form>
                      <Form method="post">
                        <input
                          type="hidden"
                          name="intent"
                          value={p.disabled ? 'enable' : 'disable'}
                        />
                        <input type="hidden" name="id" value={p.membershipId} />
                        <button
                          type="submit"
                          className="button"
                          disabled={busy || p.configured || (p.isYou && !p.disabled)}
                          title={p.isYou ? 'You cannot disable yourself' : undefined}
                        >
                          {p.disabled ? 'Enable' : 'Disable'}
                        </button>
                      </Form>
                    </div>
                    {rowErrors?.id === p.membershipId &&
                      Object.values(rowErrors.errors).map((message) => (
                        <p key={message} className="field__error" role="alert">
                          {message}
                        </p>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="panel-form" aria-label="Not signed in yet">
        <h2>Named, not signed in yet</h2>
        {pending.length === 0 ? (
          <p className="muted">Everyone who was named has signed in.</p>
        ) : (
          <table className="access-table">
            <thead>
              <tr>
                <th>Email</th>
                <th>How they will get access</th>
                <th>Role</th>
                <th>Invited on</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {pending.map((p) => (
                <tr key={p.membershipId}>
                  <td>
                    {[p.firstName, p.lastName].filter(Boolean).join(' ') || p.email}
                    {(p.firstName || p.lastName) && <span className="muted"> · {p.email}</span>}
                  </td>
                  <td>{accessSourceLabels[p.source]}</td>
                  <td>{p.role === 'admin' ? 'Admin' : 'Member'}</td>
                  <td>{formatDate(p.invitedAt.slice(0, 10))}</td>
                  <td>
                    <button
                      type="button"
                      className="button"
                      disabled={busy || p.source === 'configured'}
                      onClick={() => setRevoking(p.membershipId)}
                    >
                      Revoke
                    </button>
                    {rowErrors?.id === p.membershipId &&
                      Object.values(rowErrors.errors).map((message) => (
                        <p key={message} className="field__error" role="alert">
                          {message}
                        </p>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
