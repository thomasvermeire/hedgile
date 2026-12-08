// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { buildMenu } from '../navigation/menu';
import { Sidebar } from '../navigation/Sidebar';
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
    const currencies = screen.getByText('Currencies').closest('[aria-disabled]');
    expect(currencies).toHaveAttribute('aria-disabled', 'true');
    expect(currencies?.closest('a')).toBeNull();
    expect(screen.getByRole('link', { name: 'LME Nickel Cash' })).toHaveAttribute(
      'href',
      '/market-data/metals/ref1'
    );
    expect(screen.getAllByRole('link', { name: 'Lots' })[1]).toHaveClass('is-active');
  });
});

describe('Sidebar accordion', () => {
  function group(label: string): HTMLDetailsElement {
    const summary = screen.getByText(label).closest('summary');
    const details = summary?.parentElement;
    if (!(details instanceof HTMLDetailsElement)) throw new Error(`No group ${label}`);
    return details;
  }

  it('opens the group of the current page and only that one', () => {
    inRouter(<Sidebar menu={buildMenu([])} />, '/process/hedging');
    expect(group('Hedging').open).toBe(true);
    expect(group('Purchasing').open).toBe(false);
    expect(group('Sales').open).toBe(false);
    expect(group('Process').open).toBe(true);
    expect(group('Market Data').open).toBe(true);
  });

  it('closes the previous group when another one is opened', () => {
    inRouter(<Sidebar menu={buildMenu([])} />, '/process/hedging');
    fireEvent.click(screen.getByText('Purchasing'));
    expect(group('Purchasing').open).toBe(true);
    expect(group('Hedging').open).toBe(false);

    fireEvent.click(screen.getByText('Metals'));
    expect(group('Metals').open).toBe(true);
    expect(group('Purchasing').open).toBe(false);
  });

  it('closes an open group when it is clicked again', () => {
    inRouter(<Sidebar menu={buildMenu([])} />, '/process/hedging');
    fireEvent.click(screen.getByText('Hedging'));
    expect(group('Hedging').open).toBe(false);
  });

  it('follows navigation to a page in another group', () => {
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
