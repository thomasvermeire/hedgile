import { useState } from 'react';
import { useLoaderData } from 'react-router';
import { z } from 'zod';
import { api } from '../web/api';

export const handle = { title: 'My account · Hedgile' };

const sessionSchema = z.object({
  user: z.object({ id: z.string(), email: z.string(), name: z.string().nullable() }),
  organisation: z.object({ id: z.string(), name: z.string() }),
  role: z.enum(['admin', 'user']),
});

export async function loader() {
  return sessionSchema.parse(await api.get<unknown>('/session'));
}

const logoutResponse = z.object({ redirectTo: z.string() });

export default function Account() {
  const { user, organisation, role } = useLoaderData<typeof loader>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
      if (!response.ok) throw new Error(`Sign-out answered ${response.status}`);
      const { redirectTo } = logoutResponse.parse(await response.json());
      window.location.assign(redirectTo);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <>
      <h1>My account</h1>
      <dl className="panel-form narrow">
        <dt>Name</dt>
        <dd>{user.name ?? 'Not set'}</dd>
        <dt>Email</dt>
        <dd>{user.email}</dd>
        <dt>Organisation</dt>
        <dd>{organisation.name}</dd>
        <dt>Role</dt>
        <dd>{role === 'admin' ? 'Admin' : 'User'}</dd>
      </dl>
      <p className="muted">Your password and profile are managed in LaimonID, not in Hedgile.</p>
      {failed && (
        <p className="notice" role="alert">
          Could not sign out. Try again.
        </p>
      )}
      <div className="form-actions">
        <button type="button" className="button" disabled={busy} onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </>
  );
}
