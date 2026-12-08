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
import { api, type FieldErrors } from '../web/api';

export const handle = { title: 'Access · Settings · Hedgile' };

export async function loader() {
  return api.get<AccessView>('/access');
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const intent = form.get('intent');
  const id = form.get('id');
  if (typeof id !== 'string') throw data('Unknown person', { status: 400 });
  const path = `/access/${encodeURIComponent(id)}`;
  let result;
  if (intent === 'role') result = await api.patch(`${path}/role`, { role: form.get('role') });
  else if (intent === 'disable') result = await api.post(`${path}/disable`);
  else if (intent === 'enable') result = await api.post(`${path}/enable`);
  else throw data('Unknown action', { status: 400 });
  if (!result.ok) return { errors: result.errors, id };
  return redirect('/settings/access');
}

export default function Access() {
  const { people, pending, configuration } = useLoaderData<typeof loader>();
  const actionData = useActionData<{ errors: FieldErrors; id: string }>();
  const busy = useNavigation().state === 'submitting';
  return (
    <>
      <p className="breadcrumb">Settings</p>
      <h1>Access</h1>
      <p className="muted">
        The people of this organisation who have signed in with LaimonID. Who may enter at all is
        configuration:{' '}
        {configuration.configuredAdminEmail
          ? `the admin ${configuration.configuredAdminEmail} is set in configuration (BOOTSTRAP_ADMIN_EMAIL), everyone else needs an invitation.`
          : 'no admin is set in configuration, so everyone needs an invitation.'}
      </p>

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
                    {actionData?.id === p.membershipId &&
                      Object.values(actionData.errors).map((message) => (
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
                <th>Named on</th>
              </tr>
            </thead>
            <tbody>
              {pending.map((p) => (
                <tr key={p.membershipId}>
                  <td>{p.email}</td>
                  <td>{accessSourceLabels[p.source]}</td>
                  <td>{p.role === 'admin' ? 'Admin' : 'Member'}</td>
                  <td>{p.invitedAt.slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
