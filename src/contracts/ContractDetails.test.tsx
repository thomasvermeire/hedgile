// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localToday } from '../posting/dates';
import type { Partner } from '../partners/partners';
import { NewContractPage } from './ContractOverviewPage';
import type { ContractPickers } from './ContractForm';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const pickers: ContractPickers = {
  partners: [
    { id: 'bp_1', number: 'V000001', name: 'Glencore International AG', role: 'vendor' },
  ] as unknown as Partner[],
  materials: [{ id: 'mat_1', code: 'M-0001', name: 'Ni-Co hydroxide', metal: 'Ni' }],
  references: [],
};

function renderNew() {
  const router = createMemoryRouter(
    [
      {
        path: '/process/purchasing/contracts/new',
        element: <NewContractPage direction="purchase" pickers={pickers} />,
      },
      { path: '/process/purchasing/contracts', element: <h1>The list</h1> },
    ],
    { initialEntries: ['/process/purchasing/contracts/new'] }
  );
  return render(<RouterProvider router={router} />);
}

/** The CSS bodies of every rule that has this exact selector in its list (comments removed). */
function rulesFor(selector: string): string {
  const css = readFileSync('src/styles/app.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  let bodies = '';
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if ((match[1] ?? '').split(',').some((s) => s.trim() === selector)) bodies += match[2] ?? '';
  }
  return bodies;
}

const details = () => screen.getByRole('tabpanel', { name: 'Details' });

describe('Details tab', () => {
  it('AC1 shows three fields per row', () => {
    renderNew();
    for (const title of ['Parties and period', 'Commercial terms']) {
      const section = within(details()).getByRole('region', { name: title });
      expect(section.querySelector('.form-section__grid--3')).not.toBeNull();
    }
    // six fields make two rows of three, five make a row of three and one of two
    const parties = within(details()).getByRole('region', { name: 'Parties and period' });
    expect(parties.querySelectorAll('.form-field')).toHaveLength(6);
    expect(rulesFor('.form-section__grid--3')).toMatch(/repeat\(3,/);
  });

  it('AC2 gives each section a subtitle under its heading', () => {
    renderNew();
    const parties = within(details()).getByRole('region', { name: 'Parties and period' });
    expect(within(parties).getByText('Who the contract is with and when it runs.')).toHaveClass(
      'form-section__subtitle'
    );
    const terms = within(details()).getByRole('region', { name: 'Commercial terms' });
    expect(
      within(terms).getByText(
        'Settlement currency, provisional invoicing and costs outside the per-WMT charges.'
      )
    ).toBeInTheDocument();
    // the subtitle sits right under the heading, in the same block
    const heading = within(terms).getByRole('heading', { name: 'Commercial terms' });
    expect(heading.nextElementSibling).toHaveClass('form-section__subtitle');
  });

  it('AC3 makes selects and inputs 44 px high', () => {
    const { container } = renderNew();
    expect(container.querySelector('form.contract-record')).not.toBeNull();
    for (const selector of [
      '.contract-record .form-field input',
      '.contract-record .form-field select',
    ]) {
      expect(rulesFor(selector)).toMatch(/min-height:\s*44px/);
    }
    expect(within(details()).getByLabelText('Vendor').closest('.form-field')).not.toBeNull();
    expect(within(details()).getByLabelText('Currency').closest('.form-field')).not.toBeNull();
  });

  it('AC4 shows dates as DD Mon YYYY', async () => {
    renderNew();
    const start = within(details()).getByLabelText('Start date');
    await userEvent.type(start, '2027-01-01');
    await userEvent.tab();
    expect(start).toHaveValue('01 Jan 2027');
    const end = within(details()).getByLabelText('End date');
    await userEvent.type(end, '31 Dec 2027');
    await userEvent.tab();
    expect(end).toHaveValue('31 Dec 2027');
    expect(screen.getByRole('region', { name: 'Summary' })).toHaveTextContent(
      'Period01 Jan 2027 – 31 Dec 2027'
    );
    expect((within(details()).getByLabelText('Posting date') as HTMLInputElement).value).toMatch(
      /^\d{2} [A-Z][a-z]{2} \d{4}$/
    );
  });

  it('AC5 defaults the posting date to today in local time, not UTC', () => {
    // 23:30 local on 9 December: in a time zone ahead of UTC the UTC date is the same day or earlier,
    // in one behind UTC it is already the 10th. The local day is the 9th either way.
    const evening = new Date(2026, 11, 9, 23, 30);
    expect(localToday(evening)).toBe('2026-12-09');
    const morning = new Date(2026, 11, 10, 0, 30);
    expect(localToday(morning)).toBe('2026-12-10');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(evening);
    const { container } = renderNew();
    expect(within(details()).getByLabelText('Posting date')).toHaveValue('09 Dec 2026');
    expect(container.querySelector('input[type="hidden"][name="postingDate"]')).toHaveValue(
      '2026-12-09'
    );
  });

  it('AC6 shows 0.00 as the placeholder of the number fields', () => {
    renderNew();
    expect(within(details()).getByLabelText('Fixed costs')).toHaveAttribute('placeholder', '0.00');
    expect(within(details()).getByLabelText('Freight reimbursement')).toHaveAttribute(
      'placeholder',
      '0.00'
    );
  });

  it('AC7 has a Back to list link next to Cancel and Create contract', () => {
    renderNew();
    expect(screen.getByRole('link', { name: 'Back to list' })).toHaveAttribute(
      'href',
      '/process/purchasing/contracts'
    );
    expect(screen.getByRole('link', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create contract' })).toBeInTheDocument();
  });

  it('AC8 puts spaces around the breadcrumb separators', () => {
    renderNew();
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(crumbs.textContent).toBe('Process › Purchasing › Contracts › New purchase contract');
    expect(rulesFor(".contract-record .breadcrumb__list [aria-hidden='true']")).toMatch(
      /margin-right/
    );
  });

  it('AC9 labels the summary strip as in the design', async () => {
    renderNew();
    const strip = screen.getByRole('region', { name: 'Summary' });
    const labels = Array.from(strip.querySelectorAll('.record-page__summary-label')).map(
      (l) => l.textContent
    );
    expect(labels).toEqual([
      'Vendor',
      'Period',
      'Material · quantity',
      'Currency · provisional',
      'Contract value',
    ]);
    expect(strip).toHaveTextContent('VendorNot chosen yet');
    expect(strip).toHaveTextContent('Currency · provisionalUSD · 90 %');
    expect(strip).toHaveTextContent('Contract valueAfter save');
    await userEvent.click(screen.getByRole('tab', { name: 'Item and quality' }));
    await userEvent.selectOptions(screen.getByLabelText('Material'), 'mat_1');
    await userEvent.type(screen.getByLabelText('Quantity'), '1000');
    expect(strip).toHaveTextContent('Material · quantityNi-Co hydroxide · 1,000 mt');
  });
});
