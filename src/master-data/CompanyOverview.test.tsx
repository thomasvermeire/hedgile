// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { Company } from './companies';
import { companySummary } from './CompanyPages';
import { CompanyDetails } from './CompanyDetails';

afterEach(cleanup);

const hedgileLimited: Company = {
  id: 'co_hedgile_limited',
  name: 'Hedgile Limited',
  legalName: 'Hedgile Limited',
  commercialName: 'Hedgile Limited',
  country: 'HK',
  vatNumber: null,
  registrationNumber: null,
  addressLine1: 'Suite 2108, 21/F',
  addressLine2: 'Two Exchange Square, 8 Connaught Place',
  city: 'Central',
  postalCode: null,
  stateProvince: 'Hong Kong',
  website: null,
  contactPerson: 'Ingrid Ingot',
  contactEmail: null,
  contactPhone: null,
  stockValuationMethod: 'WAVG',
  baseCurrency: 'USD',
  reportingCurrency: null,
  address: null,
};

function show(companies: Company[] = [hedgileLimited]) {
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <>
            {companies.map((c) => (
              <section key={c.id} className="company-card panel-card" aria-label={c.name}>
                <CompanyDetails company={c} attachments={[]} />
              </section>
            ))}
          </>
        ),
      },
    ],
    { initialEntries: ['/master-data/companies'] }
  );
  return render(<RouterProvider router={router} />);
}

describe('Company overview', () => {
  it('the company summary line is country, stock valuation and base currency', () => {
    expect(companySummary(hedgileLimited)).toBe('HK · WAVG · USD');
    expect(companySummary({ ...hedgileLimited, stockValuationMethod: null })).toBe('HK · USD');
  });

  it('AC2: fields are grouped under Identity, Address and Accounting with labels above values', () => {
    show();
    const card = screen.getByRole('region', { name: 'Hedgile Limited' });
    const identity = within(card).getByRole('region', { name: 'Identity' });
    expect(within(identity).getByText('Legal name')).toBeTruthy();
    expect(within(identity).getByText('Contact person')).toBeTruthy();
    expect(within(identity).getByText('Ingrid Ingot')).toBeTruthy();
    const accounting = within(card).getByRole('region', { name: 'Accounting' });
    expect(within(accounting).getByText('Stock valuation')).toBeTruthy();
    expect(within(accounting).getByText(/Weighted average cost/)).toBeTruthy();
    expect(within(card).getByRole('region', { name: 'Address' })).toBeTruthy();
    // The label sits above the value: dt before dd, stacked (block), not in a side-by-side table.
    const term = within(identity).getByText('Legal name');
    expect(term.nextElementSibling?.tagName).toBe('DD');
    const css = readFileSync('src/styles/app.css', 'utf8');
    expect(css).toMatch(/\.company-group__grid \.detail \{\s*display: block;/);
  });

  it('AC3: the Hedgile Limited address is on at most three lines and no value breaks inside a word', () => {
    show();
    const address = screen.getByRole('region', { name: 'Address' });
    const lines = [...address.querySelectorAll('address > span')].map((l) => l.textContent);
    expect(lines).toEqual([
      'Suite 2108, 21/F, Two Exchange Square, 8 Connaught Place',
      'Central, Hong Kong',
      'HK',
    ]);
    const css = readFileSync('src/styles/app.css', 'utf8');
    // Values wrap between words only: the old `overflow-wrap: anywhere` is not applied to the card.
    const rule = (selector: string) =>
      new RegExp(
        `${selector.replace(/[.\s]/g, (m) => (m === '.' ? '\\.' : '\\s+'))}\\s*\\{([^}]*)\\}`
      ).exec(css)?.[1] ?? '';
    expect(rule('.company-group__grid .detail dd')).toContain('overflow-wrap: normal');
    expect(rule('.company-group__grid .detail dd')).toContain('word-break: normal');
    expect(rule('.company-address')).toContain('overflow-wrap: normal');
    expect(css).not.toMatch(/\.company[^{]*\{[^}]*overflow-wrap:\s*(anywhere|break-word)/);
    expect(css).not.toMatch(/\.company[^{]*\{[^}]*word-break:\s*(break-all|break-word)/);
    // Phone width: one column.
    expect(css).toMatch(
      /@media \(max-width: 600px\) \{\s*\.company-groups,\s*\.company-group__grid \{\s*grid-template-columns: 1fr;/
    );
  });

  it('AC4: base currency shows Fixed; reporting currency shows Default and an edit icon', () => {
    show();
    const accounting = screen.getByRole('region', { name: 'Accounting' });
    const base = within(accounting).getByText('Base currency').nextElementSibling as HTMLElement;
    expect(base).toHaveTextContent('USD');
    expect(within(base).getByText('Fixed')).toBeTruthy();
    expect(within(base).getByRole('link')).toHaveAttribute('href', '/settings/currencies');
    const reporting = within(accounting).getByText('Reporting currency')
      .nextElementSibling as HTMLElement;
    expect(reporting).toHaveTextContent('USD');
    expect(within(reporting).getByText('Default')).toBeTruthy();
    expect(
      within(reporting).getByRole('link', { name: 'Edit reporting currency of Hedgile Limited' })
    ).toHaveAttribute('href', '/master-data/companies/co_hedgile_limited?tab=currencies');
  });

  it('AC4: an explicit reporting currency has no Default badge', () => {
    show([{ ...hedgileLimited, reportingCurrency: 'EUR' }]);
    const reporting = screen.getByText('Reporting currency').nextElementSibling as HTMLElement;
    expect(reporting).toHaveTextContent('EUR');
    expect(within(reporting).queryByText('Default')).toBeNull();
  });
});
