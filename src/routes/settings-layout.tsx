import { NavLink, Outlet, useLoaderData } from 'react-router';
import type { SessionInfo } from '../navigation/session';
import { settingsSections } from '../settings/sections';
import { Lock } from '../ui/Lock';
import { api } from '../web/api';

/** The role decides which sections are listed (admin-only ones are hidden from members). */
export async function loader(): Promise<{ isAdmin: boolean }> {
  const session = await api.get<SessionInfo>('/session');
  return { isAdmin: session.role === 'admin' };
}

/** Settings: a sub-menu of sections around each settings page. */
export default function SettingsLayout() {
  const { isAdmin } = useLoaderData<typeof loader>();
  const sections = settingsSections.filter((s) => isAdmin || !s.adminOnly);
  return (
    <div className="settings">
      <nav className="settings__nav" aria-label="Settings">
        <ul>
          {sections.map((s) => (
            <li key={s.path}>
              <NavLink
                to={s.path ? `/settings/${s.path}` : '/settings'}
                end={!s.path}
                className={({ isActive }) =>
                  isActive ? 'settings__link is-active' : 'settings__link'
                }
              >
                <span>{s.label}</span>
                {s.locked && <Lock label={`${s.label} is locked`} />}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="settings__page">
        <Outlet />
      </div>
    </div>
  );
}
