import { Link, useLoaderData, useOutletContext } from 'react-router';
import {
  activityText,
  barWidth,
  changeText,
  HOME_PATHS,
  setupPercent,
  setupProgressText,
  totalWaiting,
  waitingText,
  whenText,
  type HomeSummary,
} from '../home/home';
import { icons, type IconName } from '../navigation/icons';
import type { SessionInfo } from '../navigation/session';
import { formatDate, formatNumber } from '../ui/format';
import { KnownBadge } from '../ui/KnownBadge';
import { api } from '../web/api';

export const handle = { title: 'Hedgile' };

export async function loader(): Promise<HomeSummary> {
  return api.get<HomeSummary>('/session/home');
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
    text: 'Contracts, invoices, certificates: Laimon reads them.',
  },
  {
    to: '/master-data/companies',
    icon: 'masterData',
    title: 'Set up your master data',
    text: 'Companies, materials, customers and vendors.',
  },
  {
    to: '/settings',
    icon: 'settings',
    title: 'Tune your settings',
    text: 'Books, markets, calendars and currencies.',
  },
];

function Check({ done }: { done: boolean }) {
  return done ? (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" className="home-check">
      <circle cx="10" cy="10" r="9" fill="var(--known)" />
      <path
        d="M6 10.5l2.5 2.5L14 7.5"
        stroke="#fff"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  ) : (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" className="home-check">
      <circle cx="10" cy="10" r="8.5" fill="none" stroke="#9ca3af" strokeWidth="1.5" />
    </svg>
  );
}

export default function Home() {
  const summary = useLoaderData<HomeSummary>();
  const session = useOutletContext<SessionInfo>();
  const { setup, waiting, prices, hedging, contracts, activity, counts } = summary;
  const waitingNow = waiting.filter((w) => w.count > 0);
  const noContracts = contracts.purchase === 0 && contracts.sales === 0;
  const glance = [
    { to: HOME_PATHS.companies, n: counts.companies, label: 'Companies' },
    { to: HOME_PATHS.materials, n: counts.materials, label: 'Materials' },
    { to: HOME_PATHS.customers, n: counts.customers, label: 'Customers' },
    { to: HOME_PATHS.vendors, n: counts.vendors, label: 'Vendors' },
  ];
  const nothingYet = glance.every((g) => g.n === 0);
  return (
    <div className="home">
      <header className="home__hero">
        <div>
          <h1>
            {greeting(new Date().getHours())}, {firstName(session.user)}
          </h1>
          <p className="home__lead">
            Welcome to Hedgile. The modules unlock one by one: start with your master data, or
            upload a document in <Link to="/laimon/documents/new">Process › Documents</Link>.
          </p>
        </div>
        <ul className="home__starts" aria-label="Get started">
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
      </header>

      <div className="home__grid">
        <section className="home-card" aria-labelledby="home-setup">
          <div className="home-card__head">
            <h2 id="home-setup">Setup checklist</h2>
            <span className="home-card__note">{setupProgressText(setup)}</span>
          </div>
          <div
            className="home-progress"
            role="progressbar"
            aria-label="Setup progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={setupPercent(setup)}
          >
            <div className="home-progress__bar" style={{ width: barWidth(setupPercent(setup)) }} />
          </div>
          <ul className="home-list">
            {setup.map((s) => (
              <li key={s.key}>
                <Link to={s.to} className="home-row" data-done={s.done}>
                  <Check done={s.done} />
                  <span className="home-row__label">{s.label}</span>
                  <span className="home-card__note">{s.done ? s.count : 'Add'}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="home-card" aria-labelledby="home-waiting">
          <div className="home-card__head">
            <h2 id="home-waiting">Waiting for you</h2>
            {waitingNow.length > 0 && (
              <span className="home-card__alert">{waitingText(waiting)}</span>
            )}
          </div>
          {totalWaiting(waiting) === 0 ? (
            <p className="home-empty">Nothing waiting</p>
          ) : (
            <ul className="home-list">
              {waitingNow.map((w) => (
                <li key={w.key}>
                  <Link to={w.to} className="home-todo">
                    <span className="home-todo__count">{w.count}</span>
                    <span className="home-todo__text">
                      <span className="home-todo__label">{w.label}</span>
                      <span className="home-card__note">{w.where}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="home-card" aria-labelledby="home-prices">
          <div className="home-card__head">
            <h2 id="home-prices">Latest metal prices</h2>
          </div>
          {prices.length === 0 ? (
            <p className="home-empty">No prices yet. Add one on a metal in the Market Data menu.</p>
          ) : (
            <ul className="home-list">
              {prices.map((p) => (
                <li key={p.referenceId}>
                  <Link to={p.to} className="home-price">
                    <span className="home-price__top">
                      <span className="home-price__name">{p.name}</span>
                      <KnownBadge status={p.status} />
                    </span>
                    <span className="home-price__main">
                      <span className="home-price__value">{formatNumber(p.value)}</span>
                      <span className="home-card__note">{p.unitLabel}</span>
                      <span
                        className={`home-price__change home-price__change--${p.change?.direction ?? 'same'}`}
                      >
                        {changeText(p.change)}
                      </span>
                    </span>
                    <span className="home-card__note home-card__note--small">
                      Price of {formatDate(p.date)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="home-card home-card--wide" aria-labelledby="home-hedging">
          <div className="home-card__head">
            <h2 id="home-hedging">Hedging position</h2>
            <Link to={HOME_PATHS.hedging} className="home-card__link">
              Hedging
            </Link>
          </div>
          {hedging.length === 0 ? (
            <p className="home-empty">
              No hedging lines yet. They appear once a contract with a final quotational period is
              saved.
            </p>
          ) : (
            <>
              {hedging.map((h) => (
                <Link
                  key={h.metal}
                  to={`${HOME_PATHS.hedging}?metal=${encodeURIComponent(h.metal)}`}
                  className="home-hedge"
                >
                  <span className="home-hedge__top">
                    <span className="home-price__name">{h.metal}</span>
                    <span className="home-card__note">
                      {formatNumber(h.pricedMt)} t priced ·{' '}
                      <span className="home-hedge__open">
                        {formatNumber(h.unpricedMt)} t unpriced
                      </span>
                    </span>
                  </span>
                  <span
                    className="home-hedge__track"
                    role="img"
                    aria-label={`${h.metal}: ${h.pricedPct}% priced`}
                  >
                    <span className="home-hedge__fill" style={{ width: barWidth(h.pricedPct) }} />
                  </span>
                </Link>
              ))}
              <p className="home-card__note">
                Unpriced quantity is open exposure to the market until its quotational period fixes.
              </p>
            </>
          )}
        </section>

        <section className="home-card" aria-labelledby="home-contracts">
          <div className="home-card__head">
            <h2 id="home-contracts">Open contracts</h2>
          </div>
          {noContracts ? (
            <p className="home-empty">
              No open contracts yet.{' '}
              <Link to={HOME_PATHS.newContract}>Start your first contract</Link>.
            </p>
          ) : (
            <>
              <div className="home-tiles">
                <Link to={HOME_PATHS.purchaseContracts} className="home-tile">
                  <span className="home-tile__value">{contracts.purchase}</span>
                  <span className="home-card__note">Purchase</span>
                </Link>
                <Link to={HOME_PATHS.salesContracts} className="home-tile">
                  <span className="home-tile__value">{contracts.sales}</span>
                  <span className="home-card__note">Sales</span>
                </Link>
              </div>
              <h3 className="home-card__eyebrow">Next due</h3>
              {contracts.next.length === 0 ? (
                <p className="home-empty">No call-offs or deliveries due.</p>
              ) : (
                <ul className="home-list">
                  {contracts.next.map((d) => (
                    <li key={`${d.kind}-${d.what}`}>
                      <Link to={d.to} className="home-due">
                        <span>{d.what}</span>
                        <span className="home-card__note">{formatDate(d.date)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        {activity && (
          <section className="home-card home-card--wide" aria-labelledby="home-activity">
            <div className="home-card__head">
              <h2 id="home-activity">Recent activity</h2>
              <Link to={HOME_PATHS.recentChanges} className="home-card__link">
                Recent changes
              </Link>
            </div>
            {activity.length === 0 ? (
              <p className="home-empty">No changes yet. Role and settings changes appear here.</p>
            ) : (
              <ul className="home-activity">
                {activity.map((a) => (
                  <li key={a.id} className="home-activity__row">
                    <span className="home-card__note home-activity__when">{whenText(a.at)}</span>
                    <span className="home-activity__what">{activityText(a)}</span>
                    <span className="home-card__note">{a.who ?? 'System'}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className="home-card" aria-labelledby="home-glance">
          <div className="home-card__head">
            <h2 id="home-glance">At a glance</h2>
          </div>
          {nothingYet ? (
            <p className="home-empty">
              Nothing here yet.{' '}
              <Link to={`${HOME_PATHS.companies}/new`}>Add your first company</Link>.
            </p>
          ) : (
            <div className="home-tiles">
              {glance.map((g) => (
                <Link key={g.label} to={g.to} className="home-tile">
                  <span className="home-tile__value">{g.n}</span>
                  <span className="home-card__note">{g.label}</span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
