// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TermsMatchSection } from './TermsMatch';
import { NOT_PRINTED_TERMS, type TermsMatch, type TermsRow } from './terms-match';

afterEach(cleanup);

const row = (over: Partial<TermsRow> & Pick<TermsRow, 'key' | 'label' | 'group'>): TermsRow => ({
  unit: '',
  rule: 'exact',
  contract: null,
  invoice: null,
  source: 'Contract',
  deviation: null,
  status: 'match',
  highlighted: false,
  note: null,
  ...over,
});

const terms: TermsMatch = {
  applies: true,
  reason: null,
  kind: 'provisional',
  tolerancePct: 5,
  highlighted: 3,
  rows: [
    row({
      key: 'payable:Ni',
      group: 'payable',
      label: 'Ni payable',
      unit: '%',
      contract: '70',
      invoice: '70.00',
    }),
    row({
      key: 'price:Ni',
      group: 'prices',
      label: 'Ni unit price',
      unit: '$/MT',
      rule: 'tolerance',
      contract: '8015',
      invoice: '8415.76',
      deviation: '5.00012',
      status: 'deviation',
      highlighted: true,
      source: 'Provisional QP 2018-12-03 to 2018-12-14, LME Nickel Cash Settlement',
    }),
    row({
      key: 'charge:DC',
      group: 'charges',
      label: 'Delivery costs',
      rule: 'tolerance',
      invoice: 'on the final invoice',
      status: 'one_side',
      highlighted: true,
      note: 'On the invoice only: the contract has no such charge',
    }),
    row({
      key: 'currency',
      group: 'terms',
      label: 'Currency',
      contract: 'USD',
      invoice: 'EUR',
      status: 'deviation',
      highlighted: true,
    }),
    row({
      key: 'origin',
      group: 'terms',
      label: 'Country of origin',
      invoice: 'New Caledonia (NC)',
      status: 'not_stated',
      note: 'The contract states no country of origin',
    }),
    row({
      key: 'dueDate',
      group: 'terms',
      label: 'Due date',
      contract: '2018-12-25',
      invoice: '2018-12-25',
    }),
  ],
};

describe('Terms and prices against the contract (story 6b1d7e86)', () => {
  it('AC1 each check shows the contract value, the invoice value and the deviation, grouped', () => {
    render(<TermsMatchSection terms={terms} />);
    const table = screen.getByRole('table', { name: 'Contract and invoice terms' });
    expect(
      within(table.querySelector('thead')!)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['Check', 'Contract / Hedgile', 'Invoice', 'Deviation', 'Status']);
    const price = within(screen.getByRole('row', { name: 'Ni unit price' }));
    expect(price.getByText('8,015')).toBeInTheDocument();
    expect(price.getByText('8,415.76')).toBeInTheDocument();
    expect(price.getByText('+5%')).toBeInTheDocument();
    expect(price.getByText(/Provisional QP 2018-12-03 to 2018-12-14/)).toBeInTheDocument();
    const due = within(screen.getByRole('row', { name: 'Due date' }));
    expect(due.getAllByText('25 Dec 2018')).toHaveLength(2);
    for (const group of [
      'Payable %',
      'Unit prices and pricing month',
      'Charges and penalties',
      'Commercial terms',
    ]) {
      expect(screen.getByRole('columnheader', { name: group })).toBeInTheDocument();
    }
  });

  it('AC5 deviations, exact-field differences and one-sided charges are highlighted; "not stated" is not', () => {
    render(<TermsMatchSection terms={terms} />);
    const highlighted = screen
      .getAllByRole('row')
      .filter((r) => r.className.includes('check-flagged'))
      .map((r) => r.getAttribute('aria-label'));
    expect(highlighted).toEqual(['Ni unit price', 'Delivery costs', 'Currency']);
    expect(screen.getByText('3 deviations')).toBeInTheDocument();
    expect(screen.getByText(/±5%, Settings > Parameters/)).toBeInTheDocument();
    expect(
      within(screen.getByRole('row', { name: 'Country of origin' })).getByText('Not stated')
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('row', { name: 'Delivery costs' })).getByText('One side only')
    ).toBeInTheDocument();
  });

  it('AC1 an invoice Hedgile computed says the three-way match compares its terms', () => {
    render(
      <TermsMatchSection
        terms={{ ...terms, applies: false, reason: NOT_PRINTED_TERMS, rows: [], highlighted: 0 }}
      />
    );
    expect(screen.getByText(/^Not a printed invoice/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
