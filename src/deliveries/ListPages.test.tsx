// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Direction } from '../contracts/contracts';
import { pageSizeKey } from '../ui/list-view';
import { CallOffForm, CallOffsList } from './CallOffPages';
import { DeliveriesList, DeliveryForm } from './DeliveryPages';
import type { CallOff, Delivery } from './deliveries';
import { callOffs, contracts, deliveries, delivery } from './lots-fixtures';
import { deliveryRows } from './list-view';
import { deliveriesAction, callOffsAction } from './route';

const post = vi.fn();
vi.mock('../web/api', () => ({
  api: { post: (...args: unknown[]) => post(...args), get: vi.fn() },
}));

beforeEach(() => {
  window.localStorage.clear();
  post.mockReset();
});
afterEach(cleanup);

function callOff(n: number, overrides: Partial<CallOff> = {}): CallOff {
  const day = String((n % 28) + 1).padStart(2, '0');
  return {
    id: `co_${n}`,
    contractId: n % 2 === 0 ? 'con_1' : 'con_2',
    contractNumber: n % 2 === 0 ? 'PC000001' : 'PC000002',
    direction: 'purchase',
    itemId: 'item_1',
    number: `CO-${String(n).padStart(3, '0')}`,
    quantity: '10',
    unit: 'mt',
    quantityBasis: null,
    quantityBasisElement: null,
    callOffDate: `2026-10-${day}`,
    systemDate: `2026-10-${day}T09:00:00Z`,
    postingDate: `2026-10-${day}`,
    ...overrides,
  };
}

function manyDeliveries(n: number): Delivery[] {
  return Array.from({ length: n }, (_, i) =>
    delivery({
      id: `dlv_${i}`,
      number: `D-${String(i).padStart(3, '0')}`,
      deliveryDate: `2026-09-${String((i % 28) + 1).padStart(2, '0')}`,
      containerType: i % 2 === 0 ? '20ft' : '40ft',
      systemDate: `2026-12-08T09:${String(i % 60).padStart(2, '0')}:00Z`,
    })
  );
}

function renderAt(path: string, element: React.ReactElement, extra: string[] = []) {
  const router = createMemoryRouter(
    [{ path, element }, ...extra.map((p) => ({ path: p, element: <h1>Elsewhere {p}</h1> }))],
    { initialEntries: [path] }
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

const rowNumbers = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.textContent ?? '');

describe('Deliveries list', () => {
  const rows = (n = 3) => deliveryRows(manyDeliveries(n), [], contracts);
  const list = (n = 3, direction: Direction = 'purchase') => (
    <DeliveriesList direction={direction} deliveries={rows(n)} />
  );

  it('AC1: Deliveries shows breadcrumb, title, count with NWW and a New delivery button at the right', () => {
    renderAt('/process/purchasing/deliveries', list());
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'Process › Purchasing › Deliveries'
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Deliveries');
    expect(screen.getByText('3 deliveries · 0 mt NWW')).toBeInTheDocument();
    const header = screen.getByRole('banner');
    const button = within(header).getByRole('link', { name: 'New delivery' });
    expect(button).toHaveAttribute('href', '/process/purchasing/deliveries/new');
    expect(button.closest('.page-header__action')).not.toBeNull();
  });

  it('AC1: the Sales list says Sales and links to the sales form', () => {
    renderAt('/process/sales/deliveries', list(3, 'sales'));
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'Process › Sales › Deliveries'
    );
    expect(screen.getByRole('link', { name: 'New delivery' })).toHaveAttribute(
      'href',
      '/process/sales/deliveries/new'
    );
  });

  it('AC1: Inbound Delivery has its own title and New button (stays under inbound-delivery)', () => {
    renderAt('/process/purchasing/inbound-delivery', list());
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Inbound deliveries');
    expect(screen.getByRole('link', { name: 'New delivery' })).toHaveAttribute(
      'href',
      '/process/purchasing/inbound-delivery/new'
    );
  });

  it('AC1: the header shows the vendor, total NWW in mt and the status chips of the approved design', () => {
    const lot = {
      id: 'l1',
      deliveryId: 'dlv_0',
      nwwKg: '20000',
    } as unknown as Parameters<typeof deliveryRows>[1][number];
    renderAt(
      '/process/purchasing/inbound-delivery',
      <DeliveriesList
        direction="purchase"
        deliveries={deliveryRows(manyDeliveries(2), [lot], contracts)}
      />
    );
    expect(screen.getByText('2 deliveries · 20 mt NWW')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Received')).toBeInTheDocument();
    expect(within(table).getByText('Lots pending')).toBeInTheDocument();
    expect(screen.getAllByText('Acme Metals AG')).toHaveLength(2);
  });

  it('AC2: has a search box, contract, call-off, container and status filters and a date range', () => {
    renderAt('/process/purchasing/deliveries', list());
    const bar = screen.getByRole('search', { name: 'Filter the list' });
    expect(
      within(bar).getByPlaceholderText('Delivery, call-off, contract or vendor')
    ).toBeInTheDocument();
    for (const name of ['Contract', 'Call-off', 'Container', 'Status']) {
      expect(within(bar).getByRole('combobox', { name })).toBeInTheDocument();
    }
    expect(within(bar).getByRole('option', { name: 'All contracts' })).toBeInTheDocument();
    expect(within(bar).getByRole('option', { name: 'All types' })).toBeInTheDocument();
    expect(within(bar).getByLabelText('Delivered from')).toBeInTheDocument();
    expect(within(bar).getByLabelText('Delivered to')).toBeInTheDocument();
  });

  it('AC2: searching, picking a container and a date range narrow the rows; Clear filters resets them', async () => {
    const user = userEvent.setup();
    renderAt('/process/purchasing/deliveries', list(6));
    await user.type(screen.getByRole('searchbox'), 'D-003');
    expect(rowNumbers()).toHaveLength(1);
    expect(screen.getByText('Showing all 1 match')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Clear filters' })[0] as HTMLElement);
    expect(rowNumbers()).toHaveLength(6);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Container' }), '20ft');
    expect(rowNumbers()).toHaveLength(3);
    await user.type(screen.getByLabelText('Delivered from'), '04 Sep 2026');
    expect(rowNumbers()).toHaveLength(1);
    await user.click(screen.getAllByRole('button', { name: 'Clear filters' })[0] as HTMLElement);
    expect(rowNumbers()).toHaveLength(6);
    expect(screen.getByLabelText('Delivered from')).toHaveValue('');
  });

  it('AC3: rows are newest first and only the 10 most recent show by default', () => {
    renderAt('/process/purchasing/deliveries', list(46));
    const rowsShown = rowNumbers();
    expect(rowsShown).toHaveLength(10);
    // 28 September is the newest delivery date; D-027 was written last of those
    expect(rowsShown[0]).toContain('D-027');
    expect(screen.getByText('Showing the 10 most recent of 46')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show 10 more' })).toBeInTheDocument();
  });

  it('AC3: Show 10 / 25 / 50 / All, Show N more, and the choice is remembered per list', async () => {
    const user = userEvent.setup();
    const first = renderAt('/process/purchasing/deliveries', list(46));
    await user.click(screen.getByRole('button', { name: 'Show 10 more' }));
    expect(rowNumbers()).toHaveLength(20);
    await user.click(screen.getByRole('button', { name: '25' }));
    expect(screen.getByRole('button', { name: '25' })).toHaveAttribute('aria-pressed', 'true');
    expect(rowNumbers()).toHaveLength(25);
    expect(screen.getByRole('button', { name: 'Show 25 more' })).toBeInTheDocument();
    expect(window.localStorage.getItem(pageSizeKey('deliveries-purchase'))).toBe('25');
    expect(window.localStorage.getItem(pageSizeKey('inbound-deliveries'))).toBeNull();
    first.unmount();
    // a new visit starts with the remembered size
    renderAt('/process/purchasing/deliveries', list(46));
    expect(rowNumbers()).toHaveLength(25);
    await user.click(screen.getByRole('button', { name: 'All' }));
    expect(rowNumbers()).toHaveLength(46);
    expect(screen.getByText('Showing all 46 deliveries')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /more$/ })).toBeNull();
  });

  it('AC5: an empty list invites to create the first delivery', () => {
    renderAt('/process/purchasing/deliveries', list(0));
    expect(screen.getByText('No deliveries yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create the first delivery' })).toHaveAttribute(
      'href',
      '/process/purchasing/deliveries/new'
    );
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('AC5: a filter with no match says so and has a Clear filters button', async () => {
    const user = userEvent.setup();
    renderAt('/process/purchasing/deliveries', list(4));
    await user.type(screen.getByRole('searchbox'), 'nothing like this');
    expect(screen.getByText(/No deliveries match/)).toBeInTheDocument();
    const table = screen.getByRole('table').closest('.data-table') as HTMLElement;
    await user.click(within(table).getByRole('button', { name: 'Clear filters' }));
    expect(rowNumbers()).toHaveLength(4);
  });
});

describe('Call-offs list', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => callOff(i));

  it('AC1: Purchasing and Sales call-offs show breadcrumb, count and a New call-off button', () => {
    renderAt(
      '/process/purchasing/call-offs',
      <CallOffsList direction="purchase" callOffs={many(3)} />
    );
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'Process › Purchasing › Call-offs'
    );
    expect(screen.getByText('3 call-offs')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New call-off' })).toHaveAttribute(
      'href',
      '/process/purchasing/call-offs/new'
    );
    cleanup();
    renderAt('/process/sales/call-offs', <CallOffsList direction="sales" callOffs={many(1)} />);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent(
      'Process › Sales › Call-offs'
    );
    expect(screen.getByText('1 call-off')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New call-off' })).toHaveAttribute(
      'href',
      '/process/sales/call-offs/new'
    );
  });

  it('AC2: has search, a contract filter and a date range, and filters by contract', async () => {
    const user = userEvent.setup();
    renderAt(
      '/process/purchasing/call-offs',
      <CallOffsList direction="purchase" callOffs={many(6)} />
    );
    const bar = screen.getByRole('search', { name: 'Filter the list' });
    expect(within(bar).getByRole('searchbox', { name: 'Search call-offs' })).toBeInTheDocument();
    expect(within(bar).getByLabelText('Call-off date from')).toBeInTheDocument();
    expect(within(bar).getByLabelText('Call-off date to')).toBeInTheDocument();
    await user.selectOptions(within(bar).getByRole('combobox', { name: 'Contract' }), 'con_1');
    expect(rowNumbers()).toHaveLength(3);
    await user.click(within(bar).getByRole('button', { name: 'Clear filters' }));
    expect(rowNumbers()).toHaveLength(6);
  });

  it('AC3: newest call-off date first, 10 by default, remembered under its own key', async () => {
    const user = userEvent.setup();
    renderAt(
      '/process/purchasing/call-offs',
      <CallOffsList direction="purchase" callOffs={many(27)} />
    );
    expect(rowNumbers()).toHaveLength(10);
    expect(rowNumbers()[0]).toContain('CO-026');
    await user.click(screen.getByRole('button', { name: '50' }));
    expect(window.localStorage.getItem(pageSizeKey('call-offs-purchase'))).toBe('50');
    expect(window.localStorage.getItem(pageSizeKey('call-offs-sales'))).toBeNull();
  });

  it('AC5: empty and no-match states', async () => {
    const user = userEvent.setup();
    renderAt('/process/sales/call-offs', <CallOffsList direction="sales" callOffs={[]} />);
    expect(screen.getByText('No call-offs yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create the first call-off' })).toBeInTheDocument();
    cleanup();
    renderAt('/process/sales/call-offs', <CallOffsList direction="sales" callOffs={many(2)} />);
    await user.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText(/No call-offs match/)).toBeInTheDocument();
  });
});

describe('New call-off and new delivery pages', () => {
  it('AC4: the new call-off form is its own page with Cancel and Save in the header and no list under it', () => {
    renderAt(
      '/process/purchasing/call-offs/new',
      <CallOffForm direction="purchase" contracts={contracts} />
    );
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('heading', { level: 1 })).toHaveTextContent('New call-off');
    expect(within(header).getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/process/purchasing/call-offs'
    );
    const save = within(header).getByRole('button', { name: 'Save call-off' });
    expect(save).toHaveAttribute('form', 'call-off-form');
    expect(document.getElementById('call-off-form')).toContainElement(
      screen.getByLabelText('Quantity')
    );
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('AC4: Cancel on the new delivery page goes back to the list it came from', async () => {
    const user = userEvent.setup();
    renderAt(
      '/process/sales/deliveries/new',
      <DeliveryForm direction="sales" callOffs={callOffs} stages={[]} />,
      ['/process/sales/deliveries']
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('New delivery');
    await user.click(screen.getByRole('link', { name: 'Cancel' }));
    expect(screen.getByText('Elsewhere /process/sales/deliveries')).toBeInTheDocument();
  });

  it('AC4: Inbound Delivery stays Inbound Delivery: Cancel and the breadcrumb point to it', () => {
    renderAt(
      '/process/purchasing/inbound-delivery/new',
      <DeliveryForm direction="purchase" callOffs={callOffs} stages={[]} />
    );
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/process/purchasing/inbound-delivery'
    );
    expect(screen.getByRole('link', { name: 'Inbound deliveries' })).toHaveAttribute(
      'href',
      '/process/purchasing/inbound-delivery'
    );
  });

  async function submit(action: typeof deliveriesAction, url: string) {
    const body = new FormData();
    body.set('callOffId', 'co_1');
    body.set('contractItem', 'con_1|item_1');
    const request = new Request(url, { method: 'POST', body });
    return (await action({ request, params: {}, context: undefined } as never)) as Response;
  }

  it('AC4: saving a delivery redirects to the list it was opened from (Inbound stays Inbound)', async () => {
    post.mockResolvedValue({ ok: true, data: { id: 'x' } });
    const inbound = await submit(
      deliveriesAction,
      'https://hedgile.test/process/purchasing/inbound-delivery/new'
    );
    expect(inbound.headers.get('Location')).toBe('/process/purchasing/inbound-delivery');
    const sales = await submit(
      deliveriesAction,
      'https://hedgile.test/process/sales/deliveries/new'
    );
    expect(sales.headers.get('Location')).toBe('/process/sales/deliveries');
  });

  it('AC4: saving a call-off redirects back to its list; a refused save stays on the form with the errors', async () => {
    post.mockResolvedValue({ ok: true, data: { id: 'x' } });
    const saved = await submit(callOffsAction, 'https://hedgile.test/process/sales/call-offs/new');
    expect(saved.headers.get('Location')).toBe('/process/sales/call-offs');
    post.mockResolvedValue({ ok: false, errors: { quantity: 'Enter a number above 0' } });
    const refused = await submit(
      callOffsAction,
      'https://hedgile.test/process/sales/call-offs/new'
    );
    expect(refused).toEqual({ errors: { quantity: 'Enter a number above 0' } });
  });
});

describe('Delivery rows', () => {
  it('AC1: a delivery with no lots is "Lots pending", NWW of its lots is added in mt', () => {
    const lots = [
      { deliveryId: 'dlv_1', nwwKg: '1500.5' },
      { deliveryId: 'dlv_1', nwwKg: '500' },
    ] as unknown as Parameters<typeof deliveryRows>[1];
    const [a, b] = deliveryRows(deliveries, lots, contracts);
    expect(a).toMatchObject({ status: 'received', lotCount: 2, nwwMt: '2.0005' });
    expect(b).toMatchObject({ status: 'pending', lotCount: 0, nwwMt: '0' });
    expect(a?.partnerName).toBe('Acme Metals AG');
  });
});
