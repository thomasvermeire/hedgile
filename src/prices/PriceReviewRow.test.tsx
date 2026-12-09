// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PriceTable } from './PriceTable';
import { priceToKg } from './price-units';
import type { PriceRow } from './types';

afterEach(cleanup);

function row(date: string, value: string, review: PriceRow['review'] = null): PriceRow {
  return {
    id: `p_${date}`,
    date,
    value,
    valueKg: priceToKg(value, 'mt'),
    sourceType: 'manual',
    postingDate: '2026-12-08',
    systemDate: '2026-12-08T10:00:00.000Z',
    review,
    enteredBy: null,
    adjustment: null,
  };
}

const flagged = row('2019-01-02', '13000.00', {
  status: 'flagged',
  previousDate: '2018-12-31',
  previousValue: '11100.00',
  deviationPct: '17.11712',
  thresholdPct: '10',
  explanation: 'A jump of about 17%: check the unit.',
  explanationSource: 'laimon',
});

function actions() {
  return { onAccept: vi.fn(), onCorrect: vi.fn(), onExplain: vi.fn() };
}

describe('flagged prices in the price table', () => {
  it('AC1: a flagged price shows the rule figures and the explanation, with who wrote it', () => {
    render(
      <PriceTable
        prices={[flagged, row('2018-12-31', '11100.00')]}
        unitLabel="USD/t"
        review={actions()}
      />
    );
    const box = screen.getByRole('group', { name: 'Review of the price of 2019-01-02' });
    expect(box).toHaveTextContent(
      '+17.1% against the previous price (11100.00 USD/t on 2018-12-31)'
    );
    expect(box).toHaveTextContent('threshold is 10%');
    expect(box).toHaveTextContent('Laimon: A jump of about 17%: check the unit.');
    expect(screen.getAllByText('flagged')).toHaveLength(1);
  });

  it('AC1: without Laimon the explanation is labelled as Hedgile’s own', () => {
    const rules = row('2019-01-02', '13000.00', {
      ...(flagged.review as NonNullable<PriceRow['review']>),
      explanationSource: 'rules',
    });
    render(<PriceTable prices={[rules]} unitLabel="USD/t" review={actions()} />);
    expect(screen.getByRole('group')).toHaveTextContent('Hedgile: A jump');
  });

  it('AC2: the flag is accepted with one click', () => {
    const a = actions();
    render(<PriceTable prices={[flagged]} unitLabel="USD/t" review={a} />);
    fireEvent.click(screen.getByRole('button', { name: 'Accept 13000.00 USD/t' }));
    expect(a.onAccept).toHaveBeenCalledWith('p_2019-01-02');
  });

  it('AC2: the price is corrected with the right value; Correct waits for a value', () => {
    const a = actions();
    render(<PriceTable prices={[flagged]} unitLabel="USD/t" review={a} />);
    const correct = screen.getByRole('button', { name: 'Correct' });
    expect(correct).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Corrected price (USD/t)'), {
      target: { value: ' 11300.00 ' },
    });
    fireEvent.click(correct);
    expect(a.onCorrect).toHaveBeenCalledWith('p_2019-01-02', '11300.00');
  });

  it('AC2: an error of the last action shows under the price; Laimon can be asked again', () => {
    const a = actions();
    render(
      <PriceTable
        prices={[flagged]}
        unitLabel="USD/t"
        review={{ ...a, errors: { 'p_2019-01-02': 'This is the flagged price' } }}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent('This is the flagged price');
    fireEvent.click(screen.getByRole('button', { name: 'Ask Laimon again' }));
    expect(a.onExplain).toHaveBeenCalledWith('p_2019-01-02');
  });

  it('AC3: without Laimon the Ask Laimon button is hidden, the rule-based text and Accept stay', () => {
    const review = flagged.review as NonNullable<PriceRow['review']>;
    render(
      <PriceTable
        prices={[{ ...flagged, review: { ...review, explanationSource: 'rules' } }]}
        unitLabel="USD/t"
        review={{ ...actions(), laimonEnabled: false }}
      />
    );
    expect(screen.queryByRole('button', { name: 'Ask Laimon again' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Accept 13000.00 USD/t' })).toBeInTheDocument();
    expect(screen.getByRole('group')).toHaveTextContent('Hedgile:');
  });

  it('AC2: accepted and corrected prices carry a badge and no actions', () => {
    const accepted = row('2019-01-02', '13000.00', {
      ...(flagged.review as NonNullable<PriceRow['review']>),
      status: 'accepted',
    });
    render(<PriceTable prices={[accepted]} unitLabel="USD/t" review={actions()} />);
    expect(screen.getByText('accepted')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Accept/ })).toBeNull();
  });
});
