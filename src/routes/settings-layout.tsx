import { Outlet } from 'react-router';
import { SettingsNav } from '../settings/SettingsNav';

/** Settings: a sub-menu of sections around each settings page. */
export default function SettingsLayout() {
  return (
    <div className="settings">
      <SettingsNav />
      <div className="settings__page">
        <Outlet />
      </div>
    </div>
  );
}
