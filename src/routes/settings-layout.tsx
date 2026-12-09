import { Outlet } from 'react-router';

/** Settings pages: the sections are in the main menu, so the page uses the full content width. */
export default function SettingsLayout() {
  return (
    <div className="settings">
      <Outlet />
    </div>
  );
}
