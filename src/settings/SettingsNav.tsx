import { NavLink } from 'react-router';
import { Lock } from '../ui/Lock';
import { settingsSections, type SettingsSection } from './sections';

function SectionLink({ section }: { section: SettingsSection }) {
  return (
    <li>
      <NavLink
        to={section.path ? `/settings/${section.path}` : '/settings'}
        end={!section.path}
        className={({ isActive }) => (isActive ? 'settings__link is-active' : 'settings__link')}
      >
        <span>{section.label}</span>
        {section.locked && <Lock label={`${section.label} is locked`} />}
      </NavLink>
    </li>
  );
}

/** The Settings sub-menu as a card; locked sections are grouped under "Coming later". */
export function SettingsNav() {
  const available = settingsSections.filter((s) => !s.locked);
  const later = settingsSections.filter((s) => s.locked);
  return (
    <nav className="settings__nav" aria-label="Settings">
      <ul>
        {available.map((s) => (
          <SectionLink key={s.path} section={s} />
        ))}
      </ul>
      {later.length > 0 && (
        <>
          <p className="settings__group eyebrow" id="settings-later">
            Coming later
          </p>
          <ul aria-labelledby="settings-later">
            {later.map((s) => (
              <SectionLink key={s.path} section={s} />
            ))}
          </ul>
        </>
      )}
    </nav>
  );
}
