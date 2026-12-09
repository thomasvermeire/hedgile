// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { buildMenu } from '../navigation/menu';
import { Sidebar } from '../navigation/Sidebar';
import SettingsLayout from '../routes/settings-layout';
import { CardList } from './CardList';
import { KnownBadge } from './KnownBadge';
import { rowClassName } from './rows';

afterEach(cleanup);

function inRouter(element: React.ReactElement, path = '/') {
  const router = createMemoryRouter([{ path: '*', element }], { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}

describe('Sidebar', () => {
  it('shows locked entries with a lock and no link', () => {
    inRouter(
      <Sidebar menu={buildMenu([{ id: 'ref1', name: 'LME Nickel Cash' }])} />,
      '/process/sales/lots'
    );
    expect(screen.getAllByText('Currencies is locked')).toHaveLength(1);
    expect(screen.getAllByText(/Quotes is locked/)).toHaveLength(2);
    // Market Data > Currencies comes first; Settings has a Currencies section too.
    const currencies = screen.getAllByText('Currencies')[0]?.closest('[aria-disabled]');
    expect(currencies).toHaveAttribute('aria-disabled', 'true');
    expect(currencies?.closest('a')).toBeNull();
    expect(screen.getByRole('link', { name: 'LME Nickel Cash' })).toHaveAttribute(
      'href',
      '/market-data/metals/ref1'
    );
    expect(screen.getAllByRole('link', { name: 'Lots' })[1]).toHaveClass('is-active');
  });
});

describe('Sidebar Settings group', () => {
  const group = () => screen.getByText('Settings').closest('details')!;

  it('AC4: is folded unless a settings page is open', () => {
    inRouter(<Sidebar menu={buildMenu([])} />, '/process/sales/lots');
    expect(group().open).toBe(false);
    cleanup();
    inRouter(<Sidebar menu={buildMenu([])} />, '/settings/books');
    expect(group().open).toBe(true);
  });

  it('AC4: General is active only on /settings, not on /settings/books', () => {
    inRouter(<Sidebar menu={buildMenu([])} />, '/settings');
    expect(screen.getByRole('link', { name: 'General' })).toHaveClass('is-active');
    cleanup();
    inRouter(<Sidebar menu={buildMenu([])} />, '/settings/books');
    expect(screen.getByRole('link', { name: 'General' })).not.toHaveClass('is-active');
    expect(screen.getByRole('link', { name: 'Books' })).toHaveClass('is-active');
  });

  it('AC2: locked sections are links with a lock that open their explanation page', () => {
    inRouter(<Sidebar menu={buildMenu([])} />, '/settings');
    const link = screen.getByRole('link', { name: /Ledgers/ });
    expect(link).toHaveAttribute('href', '/settings/ledgers');
    expect(within(link).getByText('Ledgers is locked')).toBeTruthy();
  });

  it('AC1: members do not see Access, Recent changes or Integrations; admins do', () => {
    inRouter(<Sidebar menu={buildMenu([], false)} />, '/settings');
    expect(screen.queryByRole('link', { name: 'Access' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Recent changes' })).toBeNull();
    cleanup();
    inRouter(<Sidebar menu={buildMenu([], true)} />, '/settings');
    for (const name of ['Access', 'Recent changes', 'Integrations']) {
      expect(screen.getByRole('link', { name })).toBeTruthy();
    }
  });

  it('AC5: the Settings group carries the settings-nav tour target', () => {
    inRouter(<Sidebar menu={buildMenu([])} />, '/settings');
    expect(group()).toHaveAttribute('data-tour', 'settings-nav');
  });
});

describe('Settings layout', () => {
  it('AC3: shows the page only, with no second menu column', () => {
    const router = createMemoryRouter(
      [
        {
          path: '/settings',
          Component: SettingsLayout,
          children: [{ index: true, element: <p>Page</p> }],
        },
      ],
      { initialEntries: ['/settings'] }
    );
    render(<RouterProvider router={router} />);
    expect(screen.getByText('Page')).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});

describe('Sidebar accordion', () => {
  function group(label: string): HTMLDetailsElement {
    const summary = screen.getByText(label).closest('summary');
    const details = summary?.parentElement;
    if (!(details instanceof HTMLDetailsElement)) throw new Error(`No group ${label}`);
    return details;
  }

  it('AC2: opening a top-level group closes any other open top-level group', () => {
    inRouter(<Sidebar menu={buildMenu([])} />, '/process/hedging');
    expect(group('Process').open).toBe(true);
    fireEvent.click(screen.getByText('Market Data'));
    expect(group('Market Data').open).toBe(true);
    expect(group('Process').open).toBe(false);
    fireEvent.click(screen.getByText('Master Data'));
    expect(group('Master Data').open).toBe(true);
    expect(group('Market Data').open).toBe(false);
    expect(group('Process').open).toBe(false);
  });

  it('AC3: the group of the current page and its parents are open on load, the other top-level groups closed', () => {
    inRouter(<Sidebar menu={buildMenu([])} />, '/process/hedging');
    expect(group('Process').open).toBe(true);
    expect(group('Hedging').open).toBe(true);
    expect(group('Market Data').open).toBe(false);
    expect(group('Master Data').open).toBe(false);
    expect(group('Settings').open).toBe(false);
    cleanup();
    inRouter(<Sidebar menu={buildMenu([])} />, '/settings/books');
    expect(group('Settings').open).toBe(true);
    expect(group('Process').open).toBe(false);
    expect(group('Market Data').open).toBe(false);
  });

  it('clicking the header of an open group closes it, leaving no group open', () => {
    inRouter(<Sidebar menu={buildMenu([])} />, '/process/hedging');
    fireEvent.click(screen.getByText('Process'));
    expect(group('Process').open).toBe(false);
    expect(group('Hedging').open).toBe(false);
    expect(group('Market Data').open).toBe(false);
    expect(group('Master Data').open).toBe(false);
    expect(group('Settings').open).toBe(false);
  });

  it('AC1: opening a group closes the open group at the same level, nested groups included', () => {
    inRouter(<Sidebar menu={buildMenu([])} />, '/process/hedging');
    fireEvent.click(screen.getByText('Purchasing'));
    expect(group('Purchasing').open).toBe(true);
    expect(group('Hedging').open).toBe(false);
    expect(group('Process').open).toBe(true);

    fireEvent.click(screen.getByText('Hedging'));
    expect(group('Hedging').open).toBe(true);
    expect(group('Purchasing').open).toBe(false);

    fireEvent.click(screen.getByText('Hedging'));
    expect(group('Hedging').open).toBe(false);
    expect(group('Process').open).toBe(true);
  });

  it('AC4: a page with no menu group opens no group and the menu still works', () => {
    for (const path of ['/', '/no-such-page', '/process/unknown/thing']) {
      inRouter(<Sidebar menu={buildMenu([])} />, path);
      for (const label of ['Process', 'Market Data', 'Master Data', 'Settings']) {
        expect(group(label).open).toBe(false);
      }
      fireEvent.click(screen.getByText('Master Data'));
      expect(group('Master Data').open).toBe(true);
      cleanup();
    }
  });

  it('AC3: navigating to a page in a closed group opens it and closes the others at that level', () => {
    inRouter(<Sidebar menu={buildMenu([])} />, '/process/hedging');
    fireEvent.click(screen.getByText('Sales'));
    const salesContracts = screen.getAllByRole('link', { name: 'Contracts' })[1];
    if (!salesContracts) throw new Error('No Sales > Contracts link');
    fireEvent.click(salesContracts);
    expect(group('Sales').open).toBe(true);
    expect(group('Hedging').open).toBe(false);
  });
});

describe('CardList', () => {
  it('has a plus to create and a pencil on each card', () => {
    inRouter(
      <CardList
        title="Companies"
        createTo="?new"
        createLabel="Create company"
        items={[{ id: 'c1', title: 'Rival Metals', subtitle: 'DE', editTo: '?edit=c1' }]}
      />
    );
    expect(screen.getByRole('link', { name: 'Create company' })).toHaveAttribute('href', '/?new');
    expect(screen.getByRole('link', { name: 'Edit Rival Metals' })).toHaveAttribute(
      'href',
      '/?edit=c1'
    );
  });

  it('shows no plus or pencil when not allowed', () => {
    inRouter(<CardList title="Members" items={[{ id: 'm1', title: 'Ann' }]} />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('badges and rows', () => {
  it('labels KNOWN and LAST KNOWN', () => {
    render(
      <>
        <KnownBadge status="known" />
        <KnownBadge status="last_known" />
      </>
    );
    expect(screen.getByText('KNOWN')).toHaveClass('badge--known');
    expect(screen.getByText('LAST KNOWN')).toHaveClass('badge--last-known');
  });

  it('marks backtrading rows light red', () => {
    expect(rowClassName({ backtrading: true })).toBe('row row--backtrading');
    expect(rowClassName({})).toBe('row');
  });
});

describe('Sidebar on plant pages', () => {
  it('opens Master Data and marks Companies, as on a company page', () => {
    for (const path of [
      '/master-data/plants/pl_1',
      '/master-data/plants',
      '/master-data/plants/new',
    ]) {
      inRouter(<Sidebar menu={buildMenu([])} />, path);
      expect(screen.getByText('Master Data').closest('details')?.open).toBe(true);
      expect(screen.getByRole('link', { name: 'Companies' })).toHaveClass('is-active');
      expect(screen.getByRole('link', { name: 'Materials' })).not.toHaveClass('is-active');
      cleanup();
    }
  });
});
