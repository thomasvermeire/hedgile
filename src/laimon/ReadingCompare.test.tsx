// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReadingCompare } from './ReadingCompare';
import type { Comparison, ReadingInfo } from './readings';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const readings: ReadingInfo[] = [
  {
    version: 1,
    source: 'claude',
    userId: 'u1',
    readBy: 'Ann Admin',
    model: null,
    createdAt: '2026-12-08T10:00:00.000Z',
    rules: [],
  },
  {
    version: 2,
    source: 'claude',
    userId: 'u1',
    readBy: 'Ann Admin',
    model: null,
    createdAt: '2026-12-09T09:30:00.000Z',
    rules: [],
  },
];

const comparison: Comparison = {
  version: 2,
  changes: [
    {
      field: 'totalAmount',
      oldValue: '1,000.00',
      newValue: '2,000.00',
      handEdited: true,
      applied: false,
    },
    {
      field: 'amountDue',
      oldValue: '500.00',
      newValue: '700.00',
      handEdited: true,
      applied: false,
    },
    { field: 'currency', oldValue: null, newValue: 'EUR', handEdited: false, applied: true },
  ],
};

const labels = { totalAmount: 'Total amount', amountDue: 'Amount due', currency: 'Currency' };

function setup(onChanged = vi.fn()) {
  render(
    <ReadingCompare
      draftId="drf_1"
      comparison={comparison}
      readings={readings}
      fieldLabels={labels}
      onChanged={onChanged}
    />
  );
  return onChanged;
}

describe('the compare view on the draft page', () => {
  it('AC3: shows old and new values side by side for every changed field and the reading versions', () => {
    setup();
    expect(screen.getByText(/Version 2 · Claude for Ann Admin · 2026-12-09 09:30/)).toBeTruthy();
    const row = screen.getByText('Total amount').closest('tr')!;
    expect(within(row).getByText('1,000.00')).toBeTruthy();
    expect(within(row).getByText('2,000.00')).toBeTruthy();
    const taken = screen.getByText('Currency').closest('tr')!;
    expect(within(taken).getByText('not found')).toBeTruthy();
    expect(within(taken).getByText('EUR')).toBeTruthy();
    expect(within(taken).getByText('New value taken')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Accept new value of/ })).toHaveLength(2);
  });

  it('AC3: Accept sends that one field and tells the page', async () => {
    const fetchMock = vi.fn(
      async () => new Response('{"accepted":["totalAmount"]}', { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);
    const onChanged = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Accept new value of Total amount' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/laimon/drafts/drf_1/accept');
    expect(JSON.parse(String(init.body))).toEqual({ fields: ['totalAmount'] });
  });

  it('AC3: Accept all sends all, and an error from the server stays on the page', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{"error":"invalid","issues":{"form":"Already confirmed"}}', { status: 400 })
      )
      .mockResolvedValueOnce(new Response('{"accepted":[]}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const onChanged = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }));
    await screen.findByText('Already confirmed');
    expect(onChanged).not.toHaveBeenCalled();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ all: true });
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});
