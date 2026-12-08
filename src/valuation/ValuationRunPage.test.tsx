// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeScope, progressPercent, type ValuationRun } from './runs';
import { ValuationRunPage } from './ValuationRunPage';

const get = vi.fn();
const post = vi.fn();
vi.mock('../web/api', () => ({
  api: { get: (...args: unknown[]) => get(...args), post: (...args: unknown[]) => post(...args) },
}));

const run = (over: Partial<ValuationRun> = {}): ValuationRun => ({
  id: 'vr_1',
  number: 'VR000001',
  runDate: '2019-05-05',
  status: 'done',
  scope: {},
  companyId: 'co_hedgile_limited',
  valuationMethod: 'WAVG',
  progressTotal: 10,
  progressDone: 10,
  error: null,
  startedBy: 'u1',
  startedByName: 'Ingrid Ingot',
  systemDate: '2026-12-08T10:00:00.000Z',
  postingDate: '2026-12-08',
  startedAt: null,
  finishedAt: null,
  ...over,
});

const renderPage = (runs: ValuationRun[], pollMs = 10) =>
  render(
    <MemoryRouter>
      <ValuationRunPage runs={runs} today="2026-12-08" pollMs={pollMs} />
    </MemoryRouter>
  );

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});
afterEach(cleanup);

describe('Valuation Run page', () => {
  it('AC3 lists every simulation with its date, scope, status and who started it, and links its Metal Report', () => {
    renderPage([
      run({ scope: { metals: ['Nickel'], includeKnown: true } }),
      run({ id: 'vr_2', number: 'VR000002', status: 'failed', error: 'No price of ref_x' }),
    ]);
    const row = screen.getByRole('row', { name: /VR000001/ });
    expect(row).toHaveTextContent('2019-05-05');
    expect(row).toHaveTextContent('Nickel · KNOWN lines re-priced');
    expect(row).toHaveTextContent('Done');
    expect(row).toHaveTextContent('Ingrid Ingot');
    expect(screen.getByRole('link', { name: 'Metal Report' })).toHaveAttribute(
      'href',
      '/process/hedging/reporting?run=vr_1'
    );
    expect(screen.getByRole('row', { name: /VR000002/ })).toHaveTextContent('No price of ref_x');
  });

  it('AC1 starts a run on the chosen date, shows it queued and follows its progress until done', async () => {
    post.mockResolvedValueOnce({
      ok: true,
      data: {
        run: run({
          id: 'vr_9',
          number: 'VR000009',
          status: 'queued',
          progressDone: 0,
          progressTotal: 0,
        }),
      },
    });
    let current = run({
      id: 'vr_9',
      number: 'VR000009',
      status: 'running',
      progressDone: 5,
      progressTotal: 10,
    });
    get.mockImplementation(async () => ({ run: current }));
    renderPage([], 150);
    await userEvent.clear(screen.getByLabelText('Run date'));
    await userEvent.type(screen.getByLabelText('Run date'), '2030-06-30');
    await userEvent.type(screen.getByLabelText('Metals'), 'Nickel, Cobalt');
    await userEvent.click(screen.getByRole('button', { name: 'Start valuation run' }));
    expect(post).toHaveBeenCalledWith('/valuation-runs', {
      runDate: '2030-06-30',
      scope: { metals: ['Nickel', 'Cobalt'] },
    });
    expect(await screen.findByText('Queued')).toBeInTheDocument();
    expect(await screen.findByText('5 of 10 lines')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'VR000009 progress' })).toHaveAttribute(
      'value',
      '50'
    );
    current = run({ id: 'vr_9', number: 'VR000009' });
    expect(await screen.findByText('Done')).toBeInTheDocument();
  });

  it('AC1 a run that stays queued is poked to be processed', async () => {
    const queued = run({ status: 'queued', progressDone: 0, progressTotal: 0 });
    get.mockResolvedValue({ run: queued });
    post.mockResolvedValue({ ok: true, data: { run: run() } });
    renderPage([queued]);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/valuation-runs/vr_1/process'));
    expect(await screen.findByText('Done')).toBeInTheDocument();
  });

  it('AC1 shows what the server refuses next to the field', async () => {
    post.mockResolvedValueOnce({
      ok: false,
      errors: { runDate: 'Enter a valid date (YYYY-MM-DD)' },
    });
    renderPage([]);
    await act(async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Start valuation run' }));
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid date');
  });
});

describe('run helpers', () => {
  it('describes the scope and the progress', () => {
    expect(describeScope({})).toBe('All metals');
    expect(describeScope({ metals: ['Nickel'], periodFrom: '2019-01-01', contractId: 'c' })).toBe(
      'Nickel · one contract · quote days 2019-01-01 to …'
    );
    expect(progressPercent({ status: 'running', progressDone: 1, progressTotal: 3 })).toBe(33);
    expect(progressPercent({ status: 'done', progressDone: 0, progressTotal: 0 })).toBe(100);
    expect(progressPercent({ status: 'queued', progressDone: 0, progressTotal: 0 })).toBe(0);
  });
});
