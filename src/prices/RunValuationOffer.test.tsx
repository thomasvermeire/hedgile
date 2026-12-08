// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RunValuationOffer } from './RunValuationOffer';

const post = vi.fn();
vi.mock('../web/api', () => ({ api: { post: (...args: unknown[]) => post(...args) } }));

const renderOffer = (props: { date: string; postingDate?: string }) =>
  render(
    <MemoryRouter>
      <RunValuationOffer {...props} />
    </MemoryRouter>
  );

beforeEach(() => post.mockReset());
afterEach(cleanup);

describe('Run valuation after a price', () => {
  it('AC1 offers "run valuation on this date" for a January 2019 price', () => {
    renderOffer({ date: '2019-01-15' });
    expect(screen.getByRole('button', { name: 'Run valuation on 2019-01-15' })).toBeEnabled();
    expect(screen.getByRole('link', { name: 'Choose scope first' })).toHaveAttribute(
      'href',
      '/process/hedging/valuation-run?runDate=2019-01-15'
    );
  });

  it('AC2 starts the run with the date of the price as run date', async () => {
    post.mockResolvedValue({
      ok: true,
      data: { run: { id: 'vr_1', number: 'VR000001', runDate: '2019-01-15' } },
    });
    renderOffer({ date: '2019-01-15' });
    await userEvent.click(screen.getByRole('button', { name: 'Run valuation on 2019-01-15' }));
    expect(post).toHaveBeenCalledWith('/valuation-runs', { runDate: '2019-01-15' });
    expect(
      await screen.findByText(/VR000001 started with run date 2019-01-15/)
    ).toBeInTheDocument();
  });

  it('AC2 shows why a run cannot start (e.g. the company must be chosen) and keeps the offer', async () => {
    post.mockResolvedValue({
      ok: false,
      errors: { 'scope.companyId': 'Choose the company whose valuation method the run uses' },
    });
    renderOffer({ date: '2019-01-15' });
    await userEvent.click(screen.getByRole('button', { name: 'Run valuation on 2019-01-15' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Choose the company');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Run valuation on 2019-01-15' })).toBeEnabled()
    );
  });

  it('warns when the posting date is after the date of the price, so the run would not count it', () => {
    renderOffer({ date: '2019-01-15', postingDate: '2026-12-08' });
    expect(screen.getByText(/does not count this price yet/)).toBeInTheDocument();
  });
});
