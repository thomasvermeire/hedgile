// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PriceEntryRow } from './PriceEntryRow';
import { PriceTable } from './PriceTable';

afterEach(cleanup);

const entry = { nextDate: '2019-01-02', today: '2026-12-08', testMode: false };

function renderRow(over: Partial<Parameters<typeof PriceEntryRow>[0]> = {}) {
  return render(
    <>
      <form id="f" />
      <PriceTable
        prices={[]}
        unitLabel="USD/t"
        entryRow={<PriceEntryRow formId="f" entry={entry} unitLabel="USD/t" {...over} />}
      />
    </>
  );
}

describe('AC1 the entry row', () => {
  it('AC1: proposes the next publication date of the calendar (02/01/2019 after 31/12/2018 for LME)', () => {
    renderRow();
    expect(screen.getByLabelText('Date of the new price')).toHaveValue('02 Jan 2019');
    // It is the first row of the table body, above the newest price.
    const rows = screen.getAllByRole('row');
    expect(rows[1]).toContainElement(screen.getByLabelText('Date of the new price'));
  });

  it('AC1: asks for the price in the reference unit, and the posting date defaulting to today', () => {
    renderRow();
    expect(screen.getByLabelText('New price (USD/t)')).toBeInTheDocument();
    const posting = screen.getByLabelText('Posting date');
    expect(posting).toHaveValue('08 Dec 2026');
  });

  it('AC1: a typed date is sent as the ISO date (the server decides about future dates and test mode)', () => {
    const { container } = renderRow({ entry: { ...entry, testMode: true } });
    fireEvent.change(screen.getByLabelText('Posting date'), { target: { value: '15 Dec 2026' } });
    expect(container.querySelector('input[name="postingDate"]')).toHaveValue('2026-12-15');
    expect(container.querySelector('input[name="date"]')).toHaveValue('2019-01-02');
  });

  it('AC1: says why there is no proposal for a reference without publication days', () => {
    renderRow({ entry: { ...entry, nextDate: null } });
    expect(screen.queryByLabelText('Date of the new price')).toBeNull();
    expect(screen.getByText(/no publication days/)).toBeInTheDocument();
  });
});

describe('AC2 saving', () => {
  it('AC2: shows the reason a price was refused, next to the row', () => {
    renderRow({ errors: { date: 'LME Nickel does not publish on 2019-01-05' } });
    expect(screen.getByRole('alert')).toHaveTextContent('does not publish on 2019-01-05');
    expect(screen.getByLabelText('Date of the new price')).toHaveAttribute('aria-invalid', 'true');
  });
});
