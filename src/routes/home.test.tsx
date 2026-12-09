// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { HomeSummary } from '../home/home';
import Home, { firstName, greeting } from './home';

afterEach(cleanup);

const step = (
  key: HomeSummary['setup'][number]['key'],
  label: string,
  count: number,
  to: string
) => ({
  key,
  label,
  done: count > 0,
  count,
  to,
});

/** An organisation with nothing yet. */
const empty: HomeSummary = {
  setup: [
    step('companies', 'Companies', 0, '/master-data/companies/new'),
    step('materials', 'Materials', 0, '/master-data/materials/new'),
    step('customers', 'Customers', 0, '/master-data/customers/new'),
    step('vendors', 'Vendors', 0, '/master-data/vendors/new'),
    step('contract', 'First contract', 0, '/process/purchasing/contracts/new'),
    step('document', 'First document', 0, '/laimon/documents/new'),
  ],
  waiting: [
    {
      key: 'drafts',
      count: 0,
      label: 'Document drafts to check',
      where: 'Process › Documents',
      to: '/laimon/documents/new',
    },
    {
      key: 'lots',
      count: 0,
      label: 'Lots waiting for a quality analysis',
      where: 'Process › Quality › Analysis',
      to: '/process/quality/analysis',
    },
    {
      key: 'invoices',
      count: 0,
      label: 'Invoices to confirm',
      where: 'Process › Purchasing › Invoices',
      to: '/process/purchasing/invoices',
    },
  ],
  prices: [],
  hedging: [],
  contracts: { purchase: 0, sales: 0, next: [] },
  activity: [],
  counts: { companies: 0, materials: 0, customers: 0, vendors: 0 },
};

const busy: HomeSummary = {
  ...empty,
  setup: [
    step('companies', 'Companies', 1, '/master-data/companies/new'),
    step('materials', 'Materials', 3, '/master-data/materials/new'),
    ...empty.setup.slice(2),
  ],
  waiting: [
    { ...(empty.waiting[0] as HomeSummary['waiting'][number]), count: 2 },
    {
      ...(empty.waiting[1] as HomeSummary['waiting'][number]),
      count: 1,
      label: 'Lot waiting for a quality analysis',
    },
    {
      ...(empty.waiting[2] as HomeSummary['waiting'][number]),
      count: 1,
      label: 'Invoice to confirm',
    },
  ],
  prices: [
    {
      referenceId: 'ref_co',
      name: 'Cobalt · MBLL',
      value: '15.4500',
      unitLabel: 'USD/lb',
      change: { direction: 'up', size: '0.0500' },
      date: '2026-12-08',
      status: 'known',
      to: '/market-data/metals/ref_co',
    },
    {
      referenceId: 'ref_ni',
      name: 'Nickel · LME Cash',
      value: '15320.00',
      unitLabel: 'USD/t',
      change: { direction: 'down', size: '85.00' },
      date: '2026-12-08',
      status: 'last_known',
      to: '/market-data/metals/ref_ni',
    },
  ],
  hedging: [{ metal: 'Nickel', pricedMt: '120.00', unpricedMt: '40.00', pricedPct: 75 }],
  contracts: {
    purchase: 3,
    sales: 2,
    next: [
      {
        kind: 'call-off',
        what: 'Call-off SC000002/01',
        date: '2026-12-12',
        to: '/process/sales/call-offs',
      },
      {
        kind: 'delivery',
        what: 'Delivery PC000001/01/1',
        date: '2026-12-15',
        to: '/process/purchasing/deliveries',
      },
    ],
  },
  activity: [
    {
      id: 'a1',
      kind: 'setting',
      action: 'organisation.test_mode_changed',
      subject: 'Test mode',
      before: 'Off',
      after: 'On',
      who: 'Thomas',
      at: '2026-12-09T17:19:00.000Z',
    },
  ],
  counts: { companies: 1, materials: 3, customers: 0, vendors: 2 },
};

function renderHome(summary: HomeSummary) {
  const session = { user: { id: 'u1', email: 'thomas.vermeire@x.test', name: null } };
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <Outlet context={session} />,
        children: [{ index: true, Component: Home, loader: () => summary }],
      },
    ],
    { initialEntries: ['/'] }
  );
  return render(<RouterProvider router={router} />);
}

const block = (name: string) => screen.getByRole('region', { name });

describe('the home page', () => {
  it('greets by first name, taken from the name or else the email', () => {
    expect(firstName({ name: 'Anna Peeters', email: 'a@x.test' })).toBe('Anna');
    expect(firstName({ name: null, email: 'thomas.vermeire@x.test' })).toBe('Thomas');
    expect(firstName({ name: '  ', email: 'jan@x.test' })).toBe('Jan');
  });

  it('says good morning, afternoon or evening by the hour', () => {
    expect(greeting(8)).toBe('Good morning');
    expect(greeting(12)).toBe('Good afternoon');
    expect(greeting(18)).toBe('Good evening');
  });

  it('sends documents to Process › Documents, not to Laimon', async () => {
    renderHome(busy);
    expect(await screen.findByRole('heading', { level: 1, name: /, Thomas$/ })).toBeTruthy();
    expect(screen.queryByText(/drop a document on Laimon/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Process › Documents' })).toHaveAttribute(
      'href',
      '/laimon/documents/new'
    );
    expect(screen.getByRole('link', { name: /Upload a document/ })).toHaveAttribute(
      'href',
      '/laimon/documents/new'
    );
  });

  it('AC1 shows the setup checklist with its progress, a tick for what exists and a link to add the rest', async () => {
    renderHome(busy);
    const setup = within(await screen.findByRole('region', { name: 'Setup checklist' }));
    expect(setup.getByText('2 of 6 done')).toBeTruthy();
    expect(setup.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '33');
    const rows = setup.getAllByRole('link');
    expect(rows.map((r) => r.textContent)).toEqual([
      'Companies1',
      'Materials3',
      'CustomersAdd',
      'VendorsAdd',
      'First contractAdd',
      'First documentAdd',
    ]);
    expect(rows.map((r) => r.getAttribute('data-done'))).toEqual([
      'true',
      'true',
      'false',
      'false',
      'false',
      'false',
    ]);
    expect(rows[2]).toHaveAttribute('href', '/master-data/customers/new');
    expect(rows[4]).toHaveAttribute('href', '/process/purchasing/contracts/new');
    expect(rows[5]).toHaveAttribute('href', '/laimon/documents/new');
  });

  it('AC1 reads "0 of 6 done" with an empty bar for a new organisation', async () => {
    renderHome(empty);
    const setup = within(await screen.findByRole('region', { name: 'Setup checklist' }));
    expect(setup.getByText('0 of 6 done')).toBeTruthy();
    expect(setup.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  });

  it('AC2 lists what waits, each linking to its list, and says Nothing waiting when all are zero', async () => {
    const { unmount } = renderHome(busy);
    const waiting = within(await screen.findByRole('region', { name: 'Waiting for you' }));
    expect(waiting.getByText('4 items')).toBeTruthy();
    expect(waiting.getByRole('link', { name: /2\s*Document drafts to check/ })).toHaveAttribute(
      'href',
      '/laimon/documents/new'
    );
    expect(
      waiting.getByRole('link', { name: /1\s*Lot waiting for a quality analysis/ })
    ).toHaveAttribute('href', '/process/quality/analysis');
    expect(waiting.getByRole('link', { name: /1\s*Invoice to confirm/ })).toHaveAttribute(
      'href',
      '/process/purchasing/invoices'
    );
    unmount();
    renderHome(empty);
    const none = within(await screen.findByRole('region', { name: 'Waiting for you' }));
    expect(none.getByText('Nothing waiting')).toBeTruthy();
    expect(none.queryAllByRole('link')).toHaveLength(0);
  });

  it('AC3 shows one row per metal reference with value, unit, change colour, date and status, linking to its page', async () => {
    renderHome(busy);
    const prices = within(await screen.findByRole('region', { name: 'Latest metal prices' }));
    const cobalt = prices.getByRole('link', { name: /Cobalt · MBLL/ });
    expect(cobalt).toHaveAttribute('href', '/market-data/metals/ref_co');
    expect(within(cobalt).getByText('15.4500')).toBeTruthy();
    expect(within(cobalt).getByText('USD/lb')).toBeTruthy();
    expect(within(cobalt).getByText('▲ 0.0500').className).toContain('--up');
    expect(within(cobalt).getByText('Price of 08 Dec 2026')).toBeTruthy();
    expect(within(cobalt).getByText('KNOWN')).toBeTruthy();
    const nickel = prices.getByRole('link', { name: /Nickel · LME Cash/ });
    expect(within(nickel).getByText('15,320.00')).toBeTruthy();
    expect(within(nickel).getByText('▼ 85.00').className).toContain('--down');
    expect(within(nickel).getByText('LAST KNOWN')).toBeTruthy();
  });

  it('AC3 says there are no prices yet when no reference has one', async () => {
    renderHome(empty);
    const prices = within(await screen.findByRole('region', { name: 'Latest metal prices' }));
    expect(prices.getByText(/No prices yet/)).toBeTruthy();
    expect(prices.queryAllByRole('link')).toHaveLength(0);
  });

  it('AC4 shows priced and unpriced tons with a bar per metal linking to Hedging, and a line when there are none', async () => {
    const { unmount } = renderHome(busy);
    const hedging = within(await screen.findByRole('region', { name: 'Hedging position' }));
    expect(hedging.getByRole('link', { name: 'Hedging' })).toHaveAttribute(
      'href',
      '/process/hedging'
    );
    const row = hedging.getByRole('link', { name: /Nickel/ });
    expect(row).toHaveAttribute('href', '/process/hedging?metal=Nickel');
    expect(within(row).getByText(/120.00 t priced/)).toBeTruthy();
    expect(within(row).getByText('40.00 t unpriced')).toBeTruthy();
    expect(
      within(row).getByRole('img', { name: 'Nickel: 75% priced' }).firstElementChild
    ).toHaveStyle({
      width: '75%',
    });
    unmount();
    renderHome(empty);
    const none = within(await screen.findByRole('region', { name: 'Hedging position' }));
    expect(none.getByText(/No hedging lines yet/)).toBeTruthy();
    expect(none.queryByRole('img')).toBeNull();
  });

  it('AC5 shows the open contract counts and the next two due, each linking on, and an invitation without contracts', async () => {
    const { unmount } = renderHome(busy);
    const contracts = within(await screen.findByRole('region', { name: 'Open contracts' }));
    expect(contracts.getByRole('link', { name: /3\s*Purchase/ })).toHaveAttribute(
      'href',
      '/process/purchasing/contracts'
    );
    expect(contracts.getByRole('link', { name: /2\s*Sales/ })).toHaveAttribute(
      'href',
      '/process/sales/contracts'
    );
    expect(contracts.getByRole('link', { name: /Call-off SC000002\/01/ })).toHaveTextContent(
      '12 Dec 2026'
    );
    expect(contracts.getByRole('link', { name: /Delivery PC000001\/01\/1/ })).toHaveTextContent(
      '15 Dec 2026'
    );
    unmount();
    renderHome(empty);
    const none = within(await screen.findByRole('region', { name: 'Open contracts' }));
    expect(none.getByText(/No open contracts yet/)).toBeTruthy();
    expect(none.queryByText('Purchase')).toBeNull();
  });

  it('AC6 shows recent activity (when, what, who) with a link to Recent changes, and nothing for a member', async () => {
    const { unmount } = renderHome(busy);
    const activity = within(await screen.findByRole('region', { name: 'Recent activity' }));
    expect(activity.getByRole('link', { name: 'Recent changes' })).toHaveAttribute(
      'href',
      '/settings/recent-changes'
    );
    expect(activity.getByText('09 Dec 17:19')).toBeTruthy();
    expect(activity.getByText('Test mode: On')).toBeTruthy();
    expect(activity.getByText('Thomas')).toBeTruthy();
    unmount();
    renderHome({ ...busy, activity: null });
    await screen.findByRole('region', { name: 'Setup checklist' });
    expect(screen.queryByRole('region', { name: 'Recent activity' })).toBeNull();
    expect(screen.queryByText('Recent changes')).toBeNull();
  });

  it('AC7 shows the four counts, each linking to its list, and a line for an organisation with none', async () => {
    const { unmount } = renderHome(busy);
    const glance = within(await screen.findByRole('region', { name: 'At a glance' }));
    expect(glance.getByRole('link', { name: /1\s*Companies/ })).toHaveAttribute(
      'href',
      '/master-data/companies'
    );
    expect(glance.getByRole('link', { name: /3\s*Materials/ })).toHaveAttribute(
      'href',
      '/master-data/materials'
    );
    expect(glance.getByRole('link', { name: /0\s*Customers/ })).toHaveAttribute(
      'href',
      '/master-data/customers'
    );
    expect(glance.getByRole('link', { name: /2\s*Vendors/ })).toHaveAttribute(
      'href',
      '/master-data/vendors'
    );
    unmount();
    renderHome(empty);
    const none = within(await screen.findByRole('region', { name: 'At a glance' }));
    expect(none.getByText(/Nothing here yet/)).toBeTruthy();
    expect(none.queryByText('Materials')).toBeNull();
    expect(block('Recent activity')).toBeTruthy();
  });
});
