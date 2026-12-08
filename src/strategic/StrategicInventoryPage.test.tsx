// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUDITOR_NOTICE,
  type BuildPreview,
  type EligibleLot,
  type StrategicBuild,
} from './strategic';
import { StrategicInventoryPage } from './StrategicInventoryPage';

const get = vi.fn();
const post = vi.fn();
vi.mock('../web/api', () => ({
  api: { get: (...args: unknown[]) => get(...args), post: (...args: unknown[]) => post(...args) },
}));

const lot = (n: string, price: string, kg = '64800.00000'): EligibleLot => ({
  lotId: `lot_${n}`,
  lotNumber: `PC000001/01/1/${n}`,
  contractId: 'c1',
  contractNumber: 'PC000001',
  deliveryDate: '2018-12-05',
  metalKg: kg,
  unitPrice: price,
  valueUsd: (Number(price) * Number(kg)).toFixed(2),
});

const preview: BuildPreview = {
  companyId: 'co_1',
  metal: 'Nickel',
  lots: [lot('1', '8')],
  totalKg: '64800.00000',
  totalValueUsd: '518400.00',
  averagePrice: '8.000000',
  requiresAuditorApproval: true,
  auditorNotice: AUDITOR_NOTICE,
};

const build: StrategicBuild = {
  id: 'sb_1',
  number: 'SB000001',
  companyId: 'co_1',
  companyName: 'Hedgile Limited',
  metal: 'Nickel',
  totalKg: '64800.00000',
  totalValueUsd: '518400.00',
  memo: '',
  memoSource: 'none',
  auditorNoticeAcknowledged: true,
  systemDate: '2026-12-08T10:00:00.000Z',
  postingDate: '2026-12-08',
  lots: [],
};

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});
afterEach(cleanup);

describe('Strategic Inventory page', () => {
  it('AC1 picks company and metal, lists the lots as given (cheapest first)', async () => {
    get.mockResolvedValueOnce({ lots: [lot('1', '8'), lot('2', '11.5')] });
    render(
      <StrategicInventoryPage
        companies={[{ id: 'co_1', name: 'Hedgile Limited' }]}
        metals={['Cobalt', 'Nickel']}
        builds={[]}
        testMode={false}
      />
    );
    await userEvent.selectOptions(screen.getByLabelText('Metal'), 'Nickel');
    await userEvent.click(screen.getByRole('button', { name: 'Show eligible lots' }));
    await waitFor(() => expect(screen.getByRole('table', { name: 'Eligible lots' })).toBeTruthy());
    expect(get).toHaveBeenCalledWith('/strategic-inventory/lots?companyId=co_1&metal=Nickel');
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('8.0000');
    expect(rows[1]).toHaveTextContent('11.5000');
  });

  it('AC2 shows the totals and the auditor notice before confirming, and needs the acknowledgement', async () => {
    get.mockResolvedValueOnce({ lots: [lot('1', '8')] });
    post.mockResolvedValueOnce({ ok: true, data: preview });
    render(
      <StrategicInventoryPage
        companies={[{ id: 'co_1', name: 'Hedgile Limited' }]}
        metals={['Nickel']}
        builds={[]}
        testMode={false}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Show eligible lots' }));
    await userEvent.click(await screen.findByLabelText(/Select lot/));
    const form = await screen.findByRole('form', { name: 'Confirm the build-up' });
    expect(form).toHaveTextContent('64800.00000 kg');
    expect(form).toHaveTextContent('518400.00 USD');
    expect(form).toHaveTextContent('the auditor must approve it');
    const book = screen.getByRole('button', { name: 'Book the build-up' });
    expect(book).toBeDisabled();

    post.mockResolvedValueOnce({ ok: true, data: { build } });
    await userEvent.click(screen.getByLabelText(/auditor must approve this build-up/));
    expect(book).toBeEnabled();
    await userEvent.click(book);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('SB000001'));
    expect(post).toHaveBeenLastCalledWith(
      '/strategic-inventory/builds',
      expect.objectContaining({ auditorNoticeAcknowledged: true, lotIds: ['lot_1'] })
    );
  });

  it('AC2 (memo) Laimon drafts the memo, the user edits it and it is sent with the booking as the user’s own', async () => {
    get.mockResolvedValueOnce({ lots: [lot('1', '8')] });
    post.mockResolvedValueOnce({ ok: true, data: preview });
    render(
      <StrategicInventoryPage
        companies={[{ id: 'co_1', name: 'Hedgile Limited' }]}
        metals={['Nickel']}
        builds={[]}
        testMode={false}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Show eligible lots' }));
    await userEvent.click(await screen.findByLabelText(/Select lot/));
    await screen.findByRole('form', { name: 'Confirm the build-up' });

    post.mockResolvedValueOnce({
      ok: true,
      data: { memo: 'Laimon says so.', source: 'laimon', pipeline: {} },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Draft the memo with Laimon' }));
    const box = await screen.findByLabelText('Memo for the auditor');
    await waitFor(() => expect(box).toHaveValue('Laimon says so.'));
    expect(post).toHaveBeenLastCalledWith('/strategic-inventory/memo', {
      companyId: 'co_1',
      metal: 'Nickel',
      lotIds: ['lot_1'],
    });

    await userEvent.type(box, ' And more.');
    post.mockResolvedValueOnce({ ok: true, data: { build } });
    await userEvent.click(screen.getByLabelText(/auditor must approve this build-up/));
    await userEvent.click(screen.getByRole('button', { name: 'Book the build-up' }));
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith(
        '/strategic-inventory/builds',
        expect.objectContaining({ memo: 'Laimon says so. And more.', memoSource: 'user' })
      )
    );
  });
});
