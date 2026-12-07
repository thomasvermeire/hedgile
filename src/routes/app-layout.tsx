import { LogOut } from 'lucide-react';
import { Link, Outlet, useLoaderData, type ShouldRevalidateFunctionArgs } from 'react-router';
import { LaimonPanel } from '../laimon/LaimonPanel';
import type { SessionInfo } from '../navigation/session';
import { Sidebar } from '../navigation/Sidebar';
import { formatVersionLabel } from '../versioning/version';
import { api } from '../web/api';

export async function loader(): Promise<SessionInfo> {
  return api.get<SessionInfo>('/session');
}

/** The session only changes through actions on account/settings pages; refetch after those, not on every navigation. */
export function shouldRevalidate({ formMethod }: ShouldRevalidateFunctionArgs) {
  return Boolean(formMethod && formMethod.toUpperCase() !== 'GET');
}

async function signOut() {
  const response = await fetch('/auth/logout', { method: 'POST', credentials: 'same-origin' });
  const body = (await response.json().catch(() => null)) as { redirectTo?: string } | null;
  window.location.assign(body?.redirectTo ?? '/auth/signed-out');
}

export default function AppLayout() {
  const session = useLoaderData<SessionInfo>();
  return (
    <div className="shell">
      <aside className="shell__sidebar">
        <div className="brand">
          <span className="brand__mark" aria-hidden="true">
            H
          </span>
          Hedgile
        </div>
        <Sidebar menu={session.menu} />
        <Link to="/releases" className="version-link" title="Releases">
          {formatVersionLabel(session.version)}
        </Link>
      </aside>
      <div className="shell__main">
        <header className="topbar">
          <span className="topbar__org">{session.organisation.name}</span>
          {session.testMode && (
            <span
              className="badge badge--test-mode"
              title="Test mode is on: posting dates may be in the future"
            >
              Test mode
            </span>
          )}
          <Link to="/account" className="topbar__user" title="My account">
            {session.user.name ?? session.user.email}
            <span className="muted"> · {session.role}</span>
          </Link>
          <button
            type="button"
            className="icon-button"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => void signOut()}
          >
            <LogOut aria-hidden="true" size={16} />
          </button>
        </header>
        <main className="content">
          <Outlet context={session} />
        </main>
      </div>
      <LaimonPanel enabled={session.laimonEnabled} />
    </div>
  );
}
