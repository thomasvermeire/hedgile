// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { LotForm } from '../deliveries/LotForm';
import { callOffs, contracts, deliveries, locations, lot, lots } from '../deliveries/lots-fixtures';
import type { Penalty } from './penalties';
import { contractPenalties, sourcePenalty, type PenaltySource } from './penalty-engine';
import { PenaltyResults } from './PenaltyResults';
import type { RejectionDecision } from './rejection';

afterEach(cleanup);

const asRow: Penalty = {
  lineNo: 1,
  itemLineNo: null,
  elements: 'As',
  unit: 'pct',
  freeLimit: '0.2',
  step: '0.1',
  ratePerStep: '3',
  currency: 'USD',
  rateBasis: 'dmt',
  rejectionLimit: '0.5',
  proRata: true,
  cap: null,
};
const source = (as: string, decision: RejectionDecision | null = null): PenaltySource => ({
  kind: 'lot',
  id: 'lot_1',
  number: 'PC000001/01/1/01',
  contractId: 'c1',
  itemLineNo: 1,
  nwwKg: '1250000',
  ndwKg: '1000000',
  provisional: {
    stageCode: 'PA',
    analysisId: 'a1',
    assays: [{ element: 'As', percentage: as, basis: 'NDW' }],
  },
  final: null,
  decision,
});
const decision = (d: RejectionDecision['decision']): RejectionDecision => ({
  decision: d,
  extraCosts: d === 'accept' ? '2500.00' : null,
  currency: 'USD',
  note: 'Umpire confirmed',
  decidedBy: 'usr_1',
  decidedByName: 'Ann Buyer',
  postingDate: '2019-01-10',
  systemDate: '2019-01-10T09:00:00Z',
});

interface Posted {
  fields: Record<string, string>;
}

function renderLot(penaltySource: PenaltySource) {
  const posted: Posted[] = [];
  const path = '/process/purchasing/lots/lot_1';
  const router = createMemoryRouter(
    [
      {
        path,
        element: (
          <LotForm
            direction="purchase"
            lot={lot()}
            lots={lots}
            deliveries={deliveries}
            callOffs={callOffs}
            contracts={contracts}
            locations={locations}
            quality={null}
            penalty={{ currency: 'USD', source: sourcePenalty([asRow], penaltySource) }}
          />
        ),
        action: async ({ request }) => {
          const form = await request.formData();
          const fields: Record<string, string> = {};
          for (const [key, value] of form.entries())
            if (typeof value === 'string') fields[key] = value;
          posted.push({ fields });
          return null;
        },
      },
    ],
    { initialEntries: [path] }
  );
  render(<RouterProvider router={router} />);
  return { posted };
}

describe('rejection-limit warning and decision on screen', () => {
  it('AC1 the lot page shows the rejection warning when the applied assay is above the limit', () => {
    renderLot(source('0.8'));
    const card = screen.getByRole('region', { name: 'Rejection limit' });
    expect(within(card).getByTestId('rejection-warning')).toHaveTextContent(
      'This lot: As 0.8 % is above its rejection limit of 0.5 %, by the provisional analysis (PA).'
    );
  });

  it('AC1 no card on the lot page below the limit', () => {
    renderLot(source('0.4'));
    expect(screen.queryByRole('region', { name: 'Rejection limit' })).toBeNull();
  });

  it('AC1 the contract shows the warning per lot and how many still need a decision', () => {
    const penalties = contractPenalties({ id: 'c1', currency: 'USD', penalties: [asRow] }, [
      source('0.8'),
    ]);
    if (!penalties) throw new Error('no penalties');
    render(
      <PenaltyResults penalties={penalties} lotUrl={(id) => `/process/purchasing/lots/${id}`} />
    );
    expect(screen.getByTestId('contract-rejection-warning')).toHaveTextContent(
      '1 without a reject or accept decision yet'
    );
    const lotSection = screen.getByRole('region', { name: 'Penalties of Lot PC000001/01/1/01' });
    expect(within(lotSection).getByTestId('rejection-warning')).toHaveTextContent(
      'Lot PC000001/01/1/01: As 0.8 %'
    );
    expect(
      within(lotSection).getByRole('link', { name: 'Record reject or accept on the lot' })
    ).toHaveAttribute('href', '/process/purchasing/lots/lot_1');
  });

  it("AC2 the lot page records 'accept with extended penalty' with extra costs, note and date", async () => {
    const user = userEvent.setup();
    const { posted } = renderLot(source('0.8'));
    const form = screen.getByRole('form', { name: 'Rejection decision' });
    await user.click(within(form).getByLabelText('Accept with extended penalty'));
    await user.type(within(form).getByLabelText('Extra costs (USD)'), '2500');
    await user.type(within(form).getByLabelText('Note'), 'Smelter takes it');
    await user.click(within(form).getByRole('button', { name: 'Record decision' }));
    await screen.findByRole('form', { name: 'Rejection decision' });
    expect(posted[0]?.fields).toMatchObject({
      intent: 'rejection-decision',
      decision: 'accept',
      extraCosts: '2500',
      note: 'Smelter takes it',
    });
    expect(posted[0]?.fields.postingDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // the lot's own form fields are not part of the decision
    expect(posted[0]?.fields.nww).toBeUndefined();
  });

  it('AC2 a recorded decision shows who decided, when and the note; reject has no extra costs field', async () => {
    const user = userEvent.setup();
    renderLot(source('0.8', decision('reject')));
    expect(screen.getByTestId('rejection-decision')).toHaveTextContent(
      'Rejected by Ann Buyer on 10 Jan 2019 · left out of the penalty and valuation totals · Note: Umpire confirmed'
    );
    await user.click(screen.getByRole('button', { name: 'Change the decision' }));
    expect(screen.getByLabelText('Reject the lot')).toBeChecked();
    expect(screen.queryByLabelText('Extra costs (USD)')).toBeNull();
  });

  it('AC3 the contract shows a rejected lot left out of the totals and an accepted one with its extra costs', () => {
    const penalties = contractPenalties({ id: 'c1', currency: 'USD', penalties: [asRow] }, [
      source('0.8', decision('reject')),
      { ...source('0.9', decision('accept')), id: 'lot_2', number: 'PC000001/01/1/02' },
    ]);
    if (!penalties) throw new Error('no penalties');
    render(<PenaltyResults penalties={penalties} />);
    expect(
      screen.getByRole('region', { name: 'Penalties of Lot PC000001/01/1/01' })
    ).toHaveTextContent('rejected: no penalty, left out of the totals');
    expect(
      screen.getByRole('region', { name: 'Penalties of Lot PC000001/01/1/02' })
    ).toHaveTextContent(
      'Accepted with extended penalty by Ann Buyer on 10 Jan 2019 · extra costs USD 2,500.00'
    );
    // 7 steps x 3.00 x 1,000 dmt = 21,000.00 + 2,500.00 extra costs; the rejected lot's 18,000.00 is out
    expect(screen.getByTestId('penalty-total-applied')).toHaveTextContent('USD 23,500.00');
    expect(screen.getByTestId('penalty-total-provisional')).toHaveTextContent('USD 21,000.00');
  });
});
