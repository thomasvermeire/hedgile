import { Outlet, useLoaderData } from 'react-router';
import type { SessionInfo } from '../navigation/session';
import { SettingsNav } from '../settings/SettingsNav';
import { api } from '../web/api';

/** The role decides which sections are listed (admin-only ones are hidden from members). */
export async function loader(): Promise<{ isAdmin: boolean }> {
  const session = await api.get<SessionInfo>('/session');
  return { isAdmin: session.role === 'admin' };
}

/** Settings: a sub-menu of sections around each settings page. */
export default function SettingsLayout() {
  const { isAdmin } = useLoaderData<typeof loader>();
  return (
    <div className="settings">
      <SettingsNav isAdmin={isAdmin} />
      <div className="settings__page">
        <Outlet />
      </div>
    </div>
  );
}
