// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  attribute,
  defaultWaterfallChoice,
  type Snapshot,
  type SnapshotEvent,
  type SnapshotInputs,
  type Waterfall,
  snapshotValue,
} from './model';
import { WaterfallView } from './WaterfallTab';

afterEach(cleanup);

const sources = { quantity: 'test', quality: 'test', price: 'test' };

const inputs = (n: number): SnapshotInputs => ({
  nwwKg: String(1000000 + n * 100000),
  h2oPct: String(40 + n),
  penalties: '0',
  metals: [
    {
      element: 'Ni',
      assayPct: String(40 - n),
      payablePct: String(70 + n),
      priceKg: String(10 + n),
    },
  ],
  charges: [{ code: 'S&H', amountPerWmt: String(80 + n) }],
  fixedCosts: '1000',
  freightReimbursement: '0',
  sources,
});

const kinds: SnapshotEvent[] = [
  'contracting',
  'goods_receipt',
  'quality_update',
  'provisional_invoice',
  'market_update',
  'final_invoice',
];

const events: Snapshot[] = kinds.map((event, n) => ({
  id: `s${n}`,
  contractId: 'con_1',
  event,
  label: `Event ${n} ${event}`,
  objectType: 'x',
  objectId: `o${n}`,
  eventDate: `2019-01-0${n + 1}`,
  currency: 'USD',
  inputs: inputs(n),
  ...snapshotValue(inputs(n)),
  systemDate: '2019-01-01T00:00:00Z',
  postingDate: '2019-01-01',
}));

function waterfallOf(startId: string, endId: string): Waterfall {
  const start = events.find((e) => e.id === startId) as Snapshot;
  const end = events.find((e) => e.id === endId) as Snapshot;
  return {
    contractId: 'con_1',
    events,
    start,
    end,
    attribution: attribute(start.inputs, end.inputs),
  };
}

function show(startId: string, endId: string, onChange = vi.fn()) {
  render(
    <WaterfallView
      events={events}
      waterfall={waterfallOf(startId, endId)}
      startId={startId}
      endId={endId}
      onChange={onChange}
    />
  );
  return onChange;
}

const optionsOf = (name: string) =>
  within(screen.getByLabelText(name))
    .getAllByRole('option')
    .map((o) => o.textContent ?? '');

describe('variance waterfall', () => {
  it('AC1: the default choice is Contracting as the start and the Final invoice as the end', () => {
    const choice = defaultWaterfallChoice(events);
    expect(choice).toEqual({ startId: 's0', endId: 's5' });
    show('s0', 's5');
    expect(screen.getByLabelText('Start event')).toHaveValue('s0');
    expect(screen.getByLabelText('End event')).toHaveValue('s5');
  });

  it('AC2: the start can be any event but the final invoice, and the end must follow the start', () => {
    show('s2', 's4');
    // every event but the last (the final invoice) can start
    expect(optionsOf('Start event')).toHaveLength(5);
    expect(optionsOf('Start event').join('|')).not.toMatch(/final_invoice/);
    // the end offers only events after the chosen start (s3, s4, s5)
    expect(optionsOf('End event')).toEqual([
      expect.stringContaining('provisional_invoice'),
      expect.stringContaining('market_update'),
      expect.stringContaining('final_invoice'),
    ]);
  });

  it('AC2: moving the start past the end moves the end to a later event', () => {
    const onChange = show('s0', 's2');
    fireEvent.change(screen.getByLabelText('Start event'), { target: { value: 's3' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    const [start, end] = onChange.mock.calls[0] as [string, string];
    expect(start).toBe('s3');
    // s3 is the provisional invoice: the end must come after it
    expect(['s4', 's5']).toContain(end);
  });

  it('AC3: the bars appear in the order quantity, quality, market price, pricing conditions', () => {
    show('s0', 's5');
    const order = screen
      .getAllByTestId(/^bar-/)
      .map((g) => (g.getAttribute('data-testid') ?? '').replace('bar-', ''));
    expect(order).toEqual(['start', 'quantity', 'quality', 'market', 'conditions', 'end']);
  });

  it('AC4: clicking a bar shows the inputs behind it', () => {
    show('s0', 's5');
    expect(screen.getByText('No bar selected.')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('bar-market'));
    const details = screen.getByRole('region', { name: 'Inputs behind Market price' });
    expect(within(details).getByText('Ni price')).toBeInTheDocument();
    expect(within(details).getByText('10 USD per kg')).toBeInTheDocument();
    expect(within(details).getByText('15 USD per kg')).toBeInTheDocument();
    // another bar shows its own inputs
    fireEvent.click(screen.getByTestId('bar-quantity'));
    const quantity = screen.getByRole('region', { name: 'Inputs behind Quantity (NWW)' });
    expect(within(quantity).getByText('NWW')).toBeInTheDocument();
    expect(within(quantity).getByText('1000000 kg')).toBeInTheDocument();
    expect(within(quantity).getByText('1500000 kg')).toBeInTheDocument();
  });

  it('AC4: a bar can be opened with the keyboard', () => {
    show('s0', 's5');
    fireEvent.keyDown(screen.getByTestId('bar-conditions'), { key: 'Enter' });
    expect(screen.getByRole('region', { name: 'Inputs behind Pricing conditions' })).toBeVisible();
  });

  it('AC3: the bars shown add up to the change between the start and the end value', () => {
    show('s0', 's5');
    const labels = screen
      .getAllByTestId(/^bar-(quantity|quality|market|conditions)$/)
      .map((g) => g.getAttribute('aria-label') ?? '');
    const cents = labels.map((l) => BigInt((l.split(': ')[1] ?? '0').replace('.', '')));
    const sum = cents.reduce((a, b) => a + b, 0n);
    const start = BigInt(events[0]?.totalValue.replace('.', '') ?? '0');
    const end = BigInt(events[5]?.totalValue.replace('.', '') ?? '0');
    expect(sum).toBe(end - start);
  });
});
