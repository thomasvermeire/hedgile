import { useLoaderData } from 'react-router';
import { accessSourceLabels, formatLastSeen, type AccessView } from '../access/access';
import { api } from '../web/api';

export const handle = { title: 'Access · Settings · Hedgile' };

export async function loader() {
  return api.get<AccessView>('/access');
}

export default function Access() {
  const { people, pending, configuration } = useLoaderData<typeof loader>();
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
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.membershipId}>
                  <td>
                    {p.name ?? p.email}
                    {p.name && <span className="muted"> · {p.email}</span>}
                  </td>
                  <td>{accessSourceLabels[p.source]}</td>
                  <td>{p.role === 'admin' ? 'Admin' : 'Member'}</td>
                  <td>{formatLastSeen(p.lastSeenAt)}</td>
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
