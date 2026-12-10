// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pageSizeKey } from '../ui/list-view';
import type { ContractListRow, Direction } from './contracts';
import { ContractsList } from './ContractsList';

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

const nickel = { id: 'mat_ni', code: 'M-0001', name: 'Nickel intermediate' };
const cobalt = { id: 'mat_co', code: 'M-0002', name: 'Cobalt hydroxide' };

function contract(n: number, over: Partial<ContractListRow> = {}): ContractListRow {
  const day = String((n % 28) + 1).padStart(2, '0');
  return {
    id: `con_${n}`,
    direction: 'purchase',
    number: `PC${String(n).padStart(6, '0')}`,
    partnerId: n % 2 === 0 ? 'bp_glencore' : 'bp_umicore',
    partnerName: n % 2 === 0 ? 'Glencore' : 'Umicore',
    partnerNumber: n % 2 === 0 ? 'V000001' : 'V000002',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    currency: 'USD',
    status: n % 5 === 0 ? 'closed' : 'open',
    systemDate: `2026-10-${day}T09:00:00Z`,
    postingDate: `2026-10-${day}`,
    externalNumber: null,
    counterpartyReference: null,
    ourReference: null,
    materials: n % 3 === 0 ? [nickel, cobalt] : [nickel],
    ...over,
  };
}

const many = (n: number) => Array.from({ length: n }, (_, i) => contract(i + 1));

function renderList(rows: ContractListRow[], direction: Direction = 'purchase') {
  const path = `/process/${direction === 'purchase' ? 'purchasing' : 'sales'}/contracts`;
  const router = createMemoryRouter(
    [{ path, element: <ContractsList direction={direction} contracts={rows} /> }],
    { initialEntries: [path] }
  );
  return render(<RouterProvider router={router} />);
}

const rowNumbers = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.textContent ?? '');

describe('Contracts list', () => {
  it('AC1: has a New button that opens the full-page form, per side', () => {
    renderList(many(3));
    expect(screen.getByRole('link', { name: 'New purchase contract' })).toHaveAttribute(
      'href',
      '/process/purchasing/contracts/new'
    );
    cleanup();
    renderList(
      many(3).map((c) => ({ ...c, direction: 'sales' as const })),
      'sales'
    );
    expect(screen.getByRole('link', { name: 'New sales contract' })).toHaveAttribute(
      'href',
      '/process/sales/contracts/new'
    );
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'Process › Sales › Contracts'
    );
  });

  it('AC1: has a search box and vendor, material and status filters and a date range', () => {
    renderList(many(3));
    const bar = screen.getByRole('search', { name: 'Filter the list' });
    expect(within(bar).getByPlaceholderText('Number, vendor or material')).toBeInTheDocument();
    for (const name of ['Vendor', 'Material', 'Status']) {
      expect(within(bar).getByRole('combobox', { name })).toBeInTheDocument();
    }
    expect(within(bar).getByLabelText('Posted from')).toBeInTheDocument();
    expect(within(bar).getByLabelText('Posted to')).toBeInTheDocument();
  });

  it('AC1: the Sales list filters by customer', () => {
    renderList(many(3), 'sales');
    expect(screen.getByRole('combobox', { name: 'Customer' })).toBeInTheDocument();
  });

  it('AC1: shows the 10 most recent, newest first, and Show 10 more adds the next ones', async () => {
    renderList(many(25));
    expect(rowNumbers()).toHaveLength(10);
    expect(rowNumbers()[0]).toContain('PC000025');
    expect(screen.getByText('Showing the 10 most recent of 25')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show 10 more' }));
    expect(rowNumbers()).toHaveLength(20);
  });

  it('AC1: Show 25 / 50 / All is remembered for the contracts list of that side', async () => {
    renderList(many(30));
    await userEvent.click(screen.getByRole('button', { name: '25' }));
    expect(rowNumbers()).toHaveLength(25);
    expect(window.localStorage.getItem(pageSizeKey('contracts-purchase'))).toBe('25');
    cleanup();
    renderList(many(30));
    expect(rowNumbers()).toHaveLength(25);
  });

  it('AC1: filters by vendor, by material (a contract may have several) and by status', async () => {
    renderList(many(12));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Vendor' }), 'Glencore');
    expect(rowNumbers().every((r) => r.includes('Glencore'))).toBe(true);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Vendor' }), '');
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Material' }),
      'M-0002 · Cobalt hydroxide'
    );
    // contracts 3, 6, 9 and 12 carry the cobalt item
    expect(rowNumbers()).toHaveLength(4);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Material' }), '');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'Closed');
    expect(rowNumbers()).toHaveLength(2);
  });

  it('AC1: the search looks at number, partner and material', async () => {
    renderList(many(12));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search contracts' }), 'cobalt');
    expect(rowNumbers()).toHaveLength(4);
  });

  it('AC1: a row opens the contract page', () => {
    renderList(many(2));
    expect(screen.getByRole('link', { name: 'PC000002' })).toHaveAttribute(
      'href',
      '/process/purchasing/contracts/con_2'
    );
  });
});
