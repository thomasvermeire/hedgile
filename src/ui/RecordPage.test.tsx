// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { initialTab, RecordPage, fieldError, tabsWithErrors, type RecordTab } from './RecordPage';

afterEach(cleanup);

const tabs: RecordTab[] = [
  { id: 'details', label: 'Details' },
  { id: 'pricing', label: 'Pricing conditions', hasError: true },
  { id: 'invoices', label: 'Invoices', locked: true },
];

function renderPage(over: Partial<Parameters<typeof RecordPage>[0]> = {}) {
  const router = createMemoryRouter(
    [
      {
        path: '/record',
        element: (
          <RecordPage
            breadcrumb={[
              { label: 'Process' },
              { label: 'Contracts', to: '/list' },
              { label: 'New' },
            ]}
            title="New purchase contract"
            listUrl="/list"
            formId="record-form"
            saveLabel="Create contract"
            summary={[{ label: 'Vendor', value: 'Not chosen yet' }]}
            tabs={tabs}
            lockedNote="Invoices open once the contract is saved."
            panel={(id) => <input aria-label={`field on ${id}`} />}
            {...over}
          />
        ),
      },
      { path: '/list', element: <h1>The list</h1> },
    ],
    { initialEntries: ['/record'] }
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

describe('RecordPage', () => {
  it('shows the header with Cancel and Save, the summary strip and the tabs', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'New purchase contract' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/list');
    expect(screen.getByRole('button', { name: 'Create contract' })).toHaveAttribute(
      'form',
      'record-form'
    );
    expect(screen.getByRole('region', { name: 'Summary' })).toHaveTextContent(
      'VendorNot chosen yet'
    );
    expect(screen.getAllByRole('tab').map((t) => t.firstChild?.textContent)).toEqual([
      'Details',
      'Pricing conditions',
      'Invoices',
    ]);
  });

  it('keeps every open panel mounted so one form submits the fields of all tabs', async () => {
    renderPage();
    expect(screen.getByLabelText('field on details')).toBeVisible();
    expect(screen.getByLabelText('field on pricing', { selector: 'input' })).not.toBeVisible();
    await userEvent.setup().click(screen.getByRole('tab', { name: /Pricing conditions/ }));
    expect(screen.getByRole('tab', { name: /Pricing conditions/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByLabelText('field on pricing', { selector: 'input' })).toBeVisible();
    expect(screen.getByLabelText('field on details')).not.toBeVisible();
  });

  it('marks a tab with an error and locks a tab that opens later', () => {
    renderPage();
    expect(screen.getByRole('tab', { name: /Pricing conditions/ })).toContainElement(
      screen.getByRole('img', { name: 'has errors' })
    );
    expect(screen.getByRole('tab', { name: /Invoices/ })).toBeDisabled();
    expect(screen.queryByLabelText('field on invoices')).not.toBeInTheDocument();
    expect(screen.getByText('Invoices open once the contract is saved.')).toBeInTheDocument();
  });

  it('a read-only record has Back to list and no Save', () => {
    renderPage({ formId: undefined });
    expect(screen.getByRole('link', { name: 'Back to list' })).toHaveAttribute('href', '/list');
    expect(screen.queryByRole('button', { name: /Create|Save/ })).not.toBeInTheDocument();
  });

  it('opens on the asked tab when it is open, else on the first open tab', () => {
    expect(initialTab(tabs, 'pricing')).toBe('pricing');
    expect(initialTab(tabs, 'invoices')).toBe('details');
    expect(initialTab(tabs, null)).toBe('details');
  });

  it('AC7: maps each field error to the tab that holds the field, unknown fields to the first tab', () => {
    const fields = { general: ['name', 'code'], address: ['country'], contact: ['contactEmail'] };
    expect([...tabsWithErrors({ country: 'Use a two-letter country code' }, fields)]).toEqual([
      'address',
    ]);
    expect(
      [
        ...tabsWithErrors({ name: 'Enter a name', contactEmail: 'Enter a valid email' }, fields),
      ].sort()
    ).toEqual(['contact', 'general']);
    expect([...tabsWithErrors({ other: 'x' }, fields)]).toEqual(['general']);
    expect(tabsWithErrors({ name: undefined }, fields).size).toBe(0);
    // A row of a list field (typicalAnalysis.0.percentage) marks the tab of the list.
    expect([
      ...tabsWithErrors({ 'analysis.0.percentage': 'x' }, { ...fields, analysis: ['analysis'] }),
    ]).toEqual(['analysis']);
    expect(fieldError({ 'analysis.1.element': 'Enter an element' }, 'analysis')).toBe(
      'Enter an element'
    );
    expect(fieldError({}, 'analysis')).toBeUndefined();
  });
});
