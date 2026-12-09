import { Link, useLoaderData, useOutletContext } from 'react-router';
import { icons, type IconName } from '../navigation/icons';
import type { HomeCounts, SessionInfo } from '../navigation/session';
import { api } from '../web/api';

export const handle = { title: 'Hedgile' };

export async function loader(): Promise<HomeCounts> {
  return api.get<HomeCounts>('/session/home');
}

/** "Good morning" before noon, "Good afternoon" until six, "Good evening" after. */
export function greeting(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/**
 * The name to greet someone by: the first word of their name, or else the part of
 * their email before the first dot or @ ("thomas.vermeire@x.com" → "Thomas").
 */
export function firstName(user: { name: string | null; email: string }): string {
  const name = user.name?.trim();
  const first = name ? name.split(/\s+/)[0] : user.email.split(/[.@_+-]/)[0];
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : user.email;
}

interface QuickStart {
  to: string;
  icon: IconName;
  title: string;
  text: string;
}

const quickStarts: QuickStart[] = [
  {
    to: '/laimon/documents/new',
    icon: 'documents',
    title: 'Upload a document',
    text: 'Drop a contract, invoice or certificate in Process › Documents and Laimon reads it for you.',
  },
  {
    to: '/master-data/companies',
    icon: 'masterData',
    title: 'Set up your master data',
    text: 'Add your companies, materials, customers and vendors: everything else builds on them.',
  },
  {
    to: '/settings',
    icon: 'settings',
    title: 'Tune your settings',
    text: 'Books, markets, calendars and currencies, set once for your organisation.',
  },
];

export default function Home() {
  const counts = useLoaderData<HomeCounts>();
  const session = useOutletContext<SessionInfo>();
  return (
    <div className="home">
      <header className="home__hero">
        <h1>
          {greeting(new Date().getHours())}, {firstName(session.user)}
        </h1>
        <p className="home__lead">
          Welcome to Hedgile. The modules unlock one by one: start with your master data, or upload
          a document in <Link to="/laimon/documents/new">Process › Documents</Link>.
        </p>
      </header>

      <section aria-labelledby="home-start">
        <h2 id="home-start">Get started</h2>
        <ul className="home__starts">
          {quickStarts.map((q) => {
            const Icon = icons[q.icon];
            return (
              <li key={q.to}>
                <Link to={q.to} className="home__start">
                  <Icon aria-hidden="true" size={22} className="home__start-icon" />
                  <span className="home__start-title">{q.title}</span>
                  <span className="home__start-text">{q.text}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="home-glance">
        <h2 id="home-glance">At a glance</h2>
        <div className="stats">
          <Link to="/master-data/companies" className="stat">
            <span className="stat__value">{counts.companies}</span>
            <span className="stat__label">Companies</span>
          </Link>
          <Link to="/master-data/materials" className="stat">
            <span className="stat__value">{counts.materials}</span>
            <span className="stat__label">Materials</span>
          </Link>
        </div>
      </section>
    </div>
  );
}
