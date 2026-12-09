// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PartnerRecord, PartnersList } from '../partners/PartnerPages';
import type { Partner } from '../partners/partners';
import { pageSizeKey } from '../ui/list-view';
import type { Company } from './companies';
import { CompaniesList, CompanyRecord, type CompanyRow } from './CompanyPages';
import { MaterialRecord, MaterialsList } from './MaterialPages';
import type { MaterialDetail, MaterialRow } from './materials';
import { LocationForm, PlantRecord, PlantsList } from './PlantPages';
import type { Plant } from './plants';

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

function show(element: ReactNode, url = '/') {
  const router = createMemoryRouter([{ path: '*', element }], { initialEntries: [url] });
  return render(<RouterProvider router={router} />);
}

function partner(n: number, over: Partial<Partner> = {}): Partner {
  return {
    id: `bp_${n}`,
    role: 'vendor',
    number: `V${String(n).padStart(6, '0')}`,
    name: `Vendor ${n}`,
    addressLine1: null,
    addressLine2: null,
    city: n % 2 === 0 ? 'Zug' : 'Geneva',
    postalCode: null,
    country: n % 2 === 0 ? 'CH' : 'BE',
    contactPerson: null,
    contactEmail: null,
    contactPhone: null,
    vatNumber: null,
    ...over,
  };
}

function material(n: number, over: Partial<MaterialRow> = {}): MaterialRow {
  return {
    id: `mat_${n}`,
    code: `M-${n}`,
    name: `Material ${n}`,
    metal: n % 2 === 0 ? 'Nickel' : 'Cobalt',
    createdAt: `2026-12-${String(n).padStart(2, '0')}T10:00:00.000Z`,
    payableMetals: n % 3 === 0 ? ['Ni', 'Co'] : ['Ni'],
    typicalAnalysis: [{ element: 'Ni', percentage: '40', basis: 'NDW' }],
    ...over,
  };
}

const materialDetail: MaterialDetail = {
  id: 'mat_1',
  code: 'NI-HYD',
  name: 'Nickel hydroxide',
  metal: 'Nickel',
  internalNumber: null,
  productFamily: null,
  subgroup: null,
  payableMetals: ['Ni', 'Co'],
  typicalAnalysis: [
    { element: 'H2O', percentage: '46', basis: 'NWW' },
    { element: 'Ni', percentage: '40', basis: 'NDW' },
  ],
  stockUom: 'kg',
  minStock: null,
  leadTimeDays: null,
  minReorder: null,
  dangerousGoods: false,
};

const company: Company = {
  id: 'co_1',
  name: 'Hedgile Limited',
  legalName: 'Hedgile Limited',
  commercialName: null,
  country: 'HK',
  vatNumber: null,
  registrationNumber: null,
  addressLine1: null,
  addressLine2: null,
  city: 'Central',
  postalCode: null,
  stateProvince: null,
  website: null,
  contactPerson: null,
  contactEmail: null,
  contactPhone: null,
  stockValuationMethod: 'WAVG',
  baseCurrency: 'USD',
  reportingCurrency: null,
  address: null,
};

const plant: Plant = {
  id: 'pl_1',
  companyId: 'co_1',
  internalNumber: 1,
  code: 'HK1',
  description: 'Hong Kong yard',
  address: null,
  storageLocations: [{ id: 'sl_1', plantId: 'pl_1', code: 'A1', description: 'Shed A' }],
};

function rowNames(): string[] {
  const table = screen.getByRole('table');
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((r) => r.textContent ?? '');
}

describe('master data lists (the list page standard)', () => {
  it('AC1: vendors show the 10 most recent (highest number first) with New, search and country filter', async () => {
    const user = userEvent.setup();
    const partners = Array.from({ length: 12 }, (_, i) => partner(i + 1));
    show(<PartnersList role="vendor" partners={partners} />);
    expect(screen.getByRole('link', { name: 'New vendor' })).toHaveAttribute(
      'href',
      '/master-data/vendors/new'
    );
    expect(screen.getByText('Showing the 10 most recent of 12')).toBeInTheDocument();
    const rows = rowNames();
    expect(rows).toHaveLength(10);
    expect(rows[0]).toContain('V000012');
    expect(rows[9]).toContain('V000003');
    expect(screen.getByRole('button', { name: 'Show 10 more' })).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox'), 'Vendor 7');
    expect(rowNames()).toHaveLength(1);
    await user.clear(screen.getByRole('searchbox'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Country' }), 'BE');
    expect(rowNames()).toHaveLength(6);

    // each row opens the record page, not a side panel
    expect(screen.getByRole('link', { name: 'V000011' })).toHaveAttribute(
      'href',
      '/master-data/vendors/bp_11'
    );
  });

  it('AC1: Show 25 is remembered per list; customers keep their own choice', async () => {
    const user = userEvent.setup();
    const partners = Array.from({ length: 30 }, (_, i) => partner(i + 1, { role: 'customer' }));
    show(<PartnersList role="customer" partners={partners} />);
    await user.click(screen.getByRole('button', { name: '25' }));
    expect(rowNames()).toHaveLength(25);
    expect(window.localStorage.getItem(pageSizeKey('partners-customer'))).toBe('25');
    expect(window.localStorage.getItem(pageSizeKey('partners-vendor'))).toBeNull();
    expect(screen.getByRole('link', { name: 'New customer' })).toHaveAttribute(
      'href',
      '/master-data/customers/new'
    );
  });

  it('AC1: materials are newest first by created date, filter by metal and by payable metal', async () => {
    const user = userEvent.setup();
    const materials = Array.from({ length: 12 }, (_, i) => material(i + 1));
    show(<MaterialsList materials={materials} />);
    expect(screen.getByRole('link', { name: 'New material' })).toHaveAttribute(
      'href',
      '/master-data/materials/new'
    );
    expect(screen.getByText('Showing the 10 most recent of 12')).toBeInTheDocument();
    expect(rowNames()[0]).toContain('M-12');
    // payable metal Co: materials 3, 6, 9, 12 only
    await user.selectOptions(screen.getByRole('combobox', { name: 'Payable metal' }), 'Co');
    expect(rowNames().map((r) => r.slice(0, 4))).toEqual(['M-12', 'M-9M', 'M-6M', 'M-3M']);
    expect(screen.queryByRole('combobox', { name: /dangerous/i })).toBeNull();
  });

  it('AC8: companies follow the standard, open their own page and link to the plants', () => {
    const companies: CompanyRow[] = [
      { ...company, createdAt: '2026-01-01T00:00:00.000Z' },
      {
        ...company,
        id: 'co_2',
        name: 'Rival BV',
        country: 'NL',
        createdAt: '2026-06-01T00:00:00.000Z',
      },
    ];
    show(<CompaniesList companies={companies} />);
    expect(screen.getByRole('link', { name: 'New company' })).toHaveAttribute(
      'href',
      '/master-data/companies/new'
    );
    expect(rowNames()[0]).toContain('Rival BV');
    expect(screen.getByRole('link', { name: 'Hedgile Limited' })).toHaveAttribute(
      'href',
      '/master-data/companies/co_1'
    );
    expect(screen.getByRole('link', { name: 'Plants and storage locations' })).toHaveAttribute(
      'href',
      '/master-data/plants'
    );
    expect(screen.getByRole('combobox', { name: 'Stock valuation' })).toBeInTheDocument();
    expect(document.querySelector('.split, .panel-form')).toBeNull();
  });
});

describe('master data record pages', () => {
  it('AC2: a new material is a full-width record page with General and Typical analysis tabs', () => {
    show(<MaterialRecord material={null} />, '/master-data/materials/new');
    expect(screen.getByRole('heading', { level: 1, name: 'New material' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/master-data/materials'
    );
    expect(screen.getByRole('button', { name: 'Create material' })).toBeInTheDocument();
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(['General', 'Typical analysis']);
    expect(document.querySelector('.split, .panel-form')).toBeNull();
    expect(screen.getAllByText(/Dangerous goods/).length).toBeGreaterThan(0);
  });

  it('AC2: the Typical analysis tab holds each element with its NWW / NDW basis', async () => {
    const user = userEvent.setup();
    show(<MaterialRecord material={materialDetail} />, '/master-data/materials/mat_1');
    expect(screen.getByRole('heading', { level: 1, name: 'Nickel hydroxide' })).toBeInTheDocument();
    // every panel stays mounted, so the form still submits both tabs
    expect(screen.getByLabelText('Code')).toHaveValue('NI-HYD');
    await user.click(screen.getByRole('tab', { name: 'Typical analysis' }));
    expect(screen.getByLabelText('Element 1')).toHaveValue('H2O');
    expect(screen.getByLabelText('Basis 1')).toHaveValue('NWW');
    expect(screen.getByLabelText('Basis 2')).toHaveValue('NDW');
    expect(screen.getByLabelText('Code')).not.toBeVisible();
  });

  it('AC2: a vendor has General, Address and Contact tabs; a saved one shows its number', () => {
    show(<PartnerRecord role="vendor" partner={null} />, '/master-data/vendors/new');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'General',
      'Address',
      'Contact',
    ]);
    expect(screen.getByRole('button', { name: 'Create vendor' })).toBeInTheDocument();
    cleanup();
    show(
      <PartnerRecord
        role="customer"
        partner={partner(7, { role: 'customer', number: 'C000007' })}
      />,
      '/master-data/customers/bp_7'
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Vendor 7' })).toBeInTheDocument();
    const summary = screen.getByRole('region', { name: 'Summary' });
    expect(within(summary).getByText('C000007')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/master-data/customers'
    );
  });

  it('AC7: a server error marks the tab that holds the field (partner: Address and Contact)', () => {
    show(
      <PartnerRecord
        role="vendor"
        partner={null}
        errors={{
          country: 'Use a two-letter country code, e.g. CH',
          contactEmail: 'Enter a valid email address',
        }}
      />
    );
    const dot = (name: string) =>
      within(screen.getByRole('tab', { name: new RegExp(`^${name}`) })).queryByRole('img', {
        name: 'has errors',
      });
    expect(dot('Address')).toBeInTheDocument();
    expect(dot('Contact')).toBeInTheDocument();
    expect(dot('General')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('Check the tabs marked with a dot');
  });

  it('AC7: an error in a typical analysis row marks only the Typical analysis tab', () => {
    show(
      <MaterialRecord
        material={materialDetail}
        errors={{ 'typicalAnalysis.1.percentage': 'A percentage is between 0 and 100' }}
      />
    );
    const dot = (name: string) =>
      within(screen.getByRole('tab', { name: new RegExp(`^${name}`) })).queryByRole('img', {
        name: 'has errors',
      });
    expect(dot('Typical analysis')).toBeInTheDocument();
    expect(dot('General')).toBeNull();
    // the message is shown on the tab, even though it is hidden until the tab is opened
    expect(screen.getByText('A percentage is between 0 and 100')).toBeInTheDocument();
  });

  it('AC7: a company error on the reporting currency marks the Currencies tab', () => {
    show(
      <CompanyRecord
        company={company}
        errors={{ reportingCurrency: 'Choose a currency from the list' }}
      />
    );
    expect(
      within(screen.getByRole('tab', { name: /^Currencies/ })).getByRole('img', {
        name: 'has errors',
      })
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('tab', { name: 'General' })).queryByRole('img', {
        name: 'has errors',
      })
    ).toBeNull();
  });

  it('AC8: a saved company has Overview and a Plants tab listing its plants; a new one locks it', async () => {
    const user = userEvent.setup();
    show(<CompanyRecord company={company} plants={[plant]} />, '/master-data/companies/co_1');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Overview',
      'General',
      'Address and contact',
      'Currencies',
      'Plants and storage locations',
    ]);
    await user.click(screen.getByRole('tab', { name: 'Plants and storage locations' }));
    expect(screen.getByRole('link', { name: 'HK1' })).toHaveAttribute(
      'href',
      '/master-data/plants/pl_1'
    );
    expect(screen.getByRole('link', { name: 'New plant' })).toHaveAttribute(
      'href',
      '/master-data/plants/new?companyId=co_1'
    );
    cleanup();
    show(<CompanyRecord company={null} />, '/master-data/companies/new');
    expect(screen.getByRole('tab', { name: /Plants and storage locations/ })).toBeDisabled();
    expect(screen.queryByRole('tab', { name: 'Overview' })).toBeNull();
  });

  it('AC8: ?tab=currencies opens the Currencies tab and keeps the reporting currency rule', () => {
    show(<CompanyRecord company={company} />, '/master-data/companies/co_1?tab=currencies');
    expect(screen.getByRole('tab', { name: /^Currencies/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    // no explicit reporting currency: it follows the base currency (shown as USD)
    expect(document.querySelector('input[name="reportingCurrency"]')).toHaveValue('USD');
    expect(screen.getByRole('link', { name: /Base currency is set in Settings/ })).toHaveAttribute(
      'href',
      '/settings/currencies'
    );
  });

  it('AC8: plants open full width; storage locations are a tab, and a form page of their own', async () => {
    const user = userEvent.setup();
    show(<PlantsList plants={[plant]} companies={[company]} />, '/master-data/plants');
    expect(screen.getByRole('link', { name: 'New plant' })).toHaveAttribute(
      'href',
      '/master-data/plants/new'
    );
    expect(screen.getByRole('link', { name: 'HK1' })).toHaveAttribute(
      'href',
      '/master-data/plants/pl_1'
    );
    cleanup();
    show(<PlantRecord plant={plant} companies={[company]} />, '/master-data/plants/pl_1');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'General',
      'Storage locations',
    ]);
    await user.click(screen.getByRole('tab', { name: 'Storage locations' }));
    expect(screen.getByRole('link', { name: 'Add storage location' })).toHaveAttribute(
      'href',
      '/master-data/plants/pl_1/locations/new'
    );
    cleanup();
    show(<PlantRecord plant={null} companies={[company]} companyId="co_1" />);
    expect(screen.getByRole('tab', { name: /Storage locations/ })).toBeDisabled();
    cleanup();
    show(<LocationForm plant={plant} location={plant.storageLocations[0] ?? null} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Edit A1' })).toBeInTheDocument();
    expect(screen.getByLabelText('Description')).toHaveValue('Shed A');
    expect(document.querySelector('.split, .panel-form')).toBeNull();
  });
});
