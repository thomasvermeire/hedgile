// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { Direction } from '../contracts/contracts';
import { LotsList } from './LotsList';
import { deliveries, locations, lots } from './lots-fixtures';

afterEach(cleanup);

function renderList(direction: Direction = 'purchase') {
  const side = direction === 'purchase' ? 'purchasing' : 'sales';
  const router = createMemoryRouter(
    [
      {
        path: `/process/${side}/lots`,
        element: (
          <LotsList
            direction={direction}
            lots={lots}
            deliveries={deliveries}
            locations={locations}
          />
        ),
      },
      { path: `/process/${side}/lots/new`, element: <h1>New lot form</h1> },
      { path: `/process/${side}/lots/:lotId`, element: <h1>One lot form</h1> },
    ],
    { initialEntries: [`/process/${side}/lots`] }
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

const rowFor = (lotNumber: string) =>
  screen.getByRole('link', { name: lotNumber }).closest('tr') as HTMLElement;

describe('Lots list view', () => {
  it('AC2: the header has the breadcrumb, the title, the count and totals, and a New lot button', () => {
    renderList();
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(trail).toHaveTextContent('Process › Purchasing › Lots');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Lots');
    expect(screen.getByText('3 lots · 75,450 kg NWW · 69,050.47 kg NDW')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New lot' })).toHaveAttribute(
      'href',
      '/process/purchasing/lots/new'
    );
  });

  it('AC2: the filter bar has search, delivery, storage location, assay status and a date range', () => {
    renderList();
    const bar = screen.getByRole('search', { name: 'Filter the list' });
    expect(within(bar).getByRole('searchbox', { name: 'Search lots' })).toBeInTheDocument();
    expect(within(bar).getByRole('combobox', { name: 'Delivery' })).toBeInTheDocument();
    expect(within(bar).getByRole('combobox', { name: 'Storage' })).toBeInTheDocument();
    expect(within(bar).getByRole('combobox', { name: 'Assay' })).toBeInTheDocument();
    expect(within(bar).getByLabelText('Delivered from')).toBeInTheDocument();
    expect(within(bar).getByLabelText('Delivered to')).toBeInTheDocument();
  });

  it('AC2: the table has Lot, Delivery, Storage, NWW kg, H2O %, NDW kg, metal %s, Delivered and Assay status', () => {
    renderList();
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(headers).toEqual([
      'Lot',
      'Delivery',
      'Storage',
      'NWW kg',
      'H2O %',
      'NDW kg',
      'Ni %',
      'Co %',
      'Delivered',
      'Assay status',
    ]);
    const row = within(rowFor('PC000001/01/1/01'));
    expect(row.getByText('PC000001/01/1')).toBeInTheDocument();
    expect(row.getByText('ANT / WH2 · Antwerp WH2')).toBeInTheDocument();
    expect(row.getByText('25,420')).toBeInTheDocument();
    expect(row.getByText('23,335.56')).toBeInTheDocument();
    expect(row.getByText('1.85')).toBeInTheDocument();
    expect(row.getByText('0.12')).toBeInTheDocument();
  });

  it('AC2: numbers are right-aligned and the assay status is a chip', () => {
    renderList();
    const row = within(rowFor('PC000001/01/1/01'));
    expect(row.getByText('25,420').closest('td')).toHaveClass('is-numeric');
    expect(row.getByText('Provisional')).toHaveClass('status-chip--warning');
    expect(within(rowFor('PC000001/01/1/02')).getByText('Final')).toHaveClass(
      'status-chip--success'
    );
    expect(within(rowFor('PC000001/02/1/01')).getByText('Awaiting assay')).toHaveClass(
      'status-chip--neutral'
    );
  });

  it('AC2: a lot without a figure for a metal shows a dash, and an overridden NDW is marked', () => {
    renderList();
    const row = within(rowFor('PC000001/02/1/01'));
    expect(row.getAllByText('—').length).toBeGreaterThanOrEqual(2);
    expect(row.getByText('Overridden.', { exact: false })).toBeInTheDocument();
  });

  it('AC2: search and the filters narrow the table and Clear filters brings the lots back', async () => {
    renderList();
    const rows = () => screen.getAllByRole('row').length - 1;
    expect(rows()).toBe(3);

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search lots' }), '02/1');
    expect(rows()).toBe(1);
    expect(screen.getByText('Showing 1 of 3 lots')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(rows()).toBe(3);

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Delivery' }), 'dlv_1');
    expect(rows()).toBe(2);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Storage' }), 'sloc_2');
    expect(rows()).toBe(1);
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Assay' }), 'awaiting');
    expect(rows()).toBe(1);
    expect(screen.getByRole('link', { name: 'PC000001/02/1/01' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    await userEvent.type(screen.getByLabelText('Delivered from'), '1 Dec 2026');
    expect(rows()).toBe(2);
    await userEvent.type(screen.getByLabelText('Delivered to'), '5 Dec 2026');
    expect(rows()).toBe(1);
    expect(screen.getByRole('link', { name: 'PC000001/01/1/02' })).toBeInTheDocument();
  });

  it('AC2: a filter that matches nothing says so', async () => {
    renderList();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search lots' }), 'zzz');
    expect(screen.getByText('No lots match the filters.')).toBeInTheDocument();
  });

  it('AC3: New lot opens the form on its own address and no form sits below the list', async () => {
    const { router, container } = renderList();
    expect(container.querySelector('form')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save lot' })).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'New lot' }));
    expect(router.state.location.pathname).toBe('/process/purchasing/lots/new');
    expect(screen.getByRole('heading', { name: 'New lot form' })).toBeInTheDocument();
  });

  it('AC3: a row opens its lot through a link on its own address', async () => {
    const { router } = renderList();
    const link = screen.getByRole('link', { name: 'PC000001/01/1/02' });
    expect(link).toHaveAttribute('href', '/process/purchasing/lots/lot_2');
    await userEvent.click(link);
    expect(router.state.location.pathname).toBe('/process/purchasing/lots/lot_2');
  });

  it('AC8: delivery dates read 08 Dec 2026, never 08/12/2026', () => {
    const { container } = renderList();
    expect(screen.getByText('08 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('03 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('27 Nov 2026')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(container.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('AC2: Sales > Lots is the same view on the sales side', () => {
    renderList('sales');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'Process › Sales › Lots'
    );
    expect(screen.getByRole('link', { name: 'New lot' })).toHaveAttribute(
      'href',
      '/process/sales/lots/new'
    );
  });
});
