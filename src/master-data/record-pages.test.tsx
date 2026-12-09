// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import type { ReactNode } from 'react';
import { createMemoryRouter, RouterProvider, type ActionFunctionArgs } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PartnerRecord, partnerFormValues } from '../partners/PartnerPages';
import { partnerInput, type Partner } from '../partners/partners';
import { countryLabel, countryOptions } from '../ui/countries';
import { companyInput, type Company } from './companies';
import { CompanyRecord, companyAddress, companyFormValues, companySummary } from './CompanyPages';
import { MaterialRecord, materialBody, materialFields } from './MaterialPages';
import { materialInput, type MaterialDetail } from './materials';
import { PlantRecord } from './PlantPages';
import type { Plant } from './plants';
import type { RelatedContract } from './related-contracts';

afterEach(cleanup);

/** What each card's Save sent to the route's action, as plain fields. */
let sent: Record<string, string>[] = [];
beforeEach(() => {
  sent = [];
});

async function saveAction({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const fields: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === 'string') fields[key] = value;
  sent.push(fields);
  return { saved: fields.card ?? '' };
}

function show(element: ReactNode, url = '/') {
  const router = createMemoryRouter([{ path: '*', element, action: saveAction }], {
    initialEntries: [url],
  });
  return render(<RouterProvider router={router} />);
}

const company: Company = {
  id: 'co_1',
  name: 'Hedgile Limited',
  legalName: 'Hedgile Limited',
  commercialName: 'Hedgile Limited',
  country: 'HK',
  vatNumber: null,
  registrationNumber: null,
  addressLine1: 'Suite 2108, 21/F, Two Exchange Square',
  addressLine2: '8 Connaught Place',
  city: 'Central',
  postalCode: null,
  stateProvince: null,
  website: null,
  contactPerson: 'Ingrid Ingot',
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
  storageLocations: [
    { id: 'sl_1', plantId: 'pl_1', code: 'A1', description: 'Shed A' },
    { id: 'sl_2', plantId: 'pl_1', code: 'B2', description: 'Shed B' },
  ],
};

const material: MaterialDetail = {
  id: 'mat_1',
  code: 'NI-CATH',
  name: 'Nickel cathodes',
  metal: 'Nickel',
  internalNumber: null,
  productFamily: null,
  subgroup: null,
  payableMetals: ['Ni'],
  typicalAnalysis: [{ element: 'Ni', percentage: '99.8', basis: 'NDW' }],
  stockUom: 'kg',
  minStock: null,
  leadTimeDays: null,
  minReorder: null,
  dangerousGoods: false,
};

const customer: Partner = {
  id: 'bp_1',
  role: 'customer',
  number: 'C000001',
  name: 'Traxys Far East Limited',
  addressLine1: null,
  addressLine2: null,
  city: null,
  postalCode: null,
  country: 'HK',
  contactPerson: null,
  contactEmail: null,
  contactPhone: null,
  vatNumber: null,
};

const contract: RelatedContract = {
  id: 'c_1',
  number: 'SC000001',
  direction: 'sales',
  status: 'open',
  partnerName: 'Traxys Far East Limited',
  materials: ['Nickel hydroxide'],
  startDate: '2026-01-01',
  endDate: '2026-12-31',
  quantity: '1,200 mt',
  delivered: '300 mt',
};

const css = readFileSync('src/styles/app.css', 'utf8');
const cssRule = (selector: string): string => {
  const escaped = selector.replace(/[.\\[\]()*+?^$|]/g, '\\$&');
  return new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
};

const card = (name: string) => screen.getByRole('region', { name });
const cardValues = (name: string) => within(card(name)).getAllByRole('term');

describe('master data record pages (two-item menu, equal cards, edit in the card)', () => {
  it('AC1: every page has a two-item menu that opens on General, no summary strip and no page-level Save or Cancel', () => {
    const pages: [ReactNode, string[]][] = [
      [<CompanyRecord key="c" company={company} />, ['General', 'Plants and storage locations']],
      [<MaterialRecord key="m" material={material} />, ['General', 'Used in contracts']],
      [<PartnerRecord key="p" role="customer" partner={customer} />, ['General', 'Contracts']],
      [
        <PartnerRecord key="v" role="vendor" partner={{ ...customer, role: 'vendor' }} />,
        ['General', 'Contracts'],
      ],
    ];
    for (const [page, labels] of pages) {
      show(page);
      expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(labels);
      expect(screen.getByRole('tab', { name: 'General' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.queryByRole('region', { name: 'Summary' })).toBeNull();
      expect(screen.queryByRole('button', { name: /^(Save|Save changes|Cancel)$/ })).toBeNull();
      expect(screen.queryByRole('link', { name: 'Cancel' })).toBeNull();
      expect(screen.getByRole('link', { name: 'Back to list' })).toBeInTheDocument();
      cleanup();
    }
  });

  it('AC1: the header has a breadcrumb with spaces around the arrow, the name as h1 and the number beside it', () => {
    show(<MaterialRecord material={material} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Nickel cathodes' })).toBeInTheDocument();
    expect(screen.getByText('NI-CATH', { selector: '.mdr-code' })).toBeInTheDocument();
    expect(document.querySelector('.mdr-crumb')?.textContent).toBe('Master data › Materials');
    expect(screen.getByRole('link', { name: 'Materials' })).toHaveAttribute(
      'href',
      '/master-data/materials'
    );
  });

  it('AC2: General stacks full-width cards of equal size, each with a title, Edit and one row of four values', () => {
    const cases: [ReactNode, string[]][] = [
      [
        <CompanyRecord key="c" company={company} />,
        ['General', 'Address and contact', 'Accounting'],
      ],
      [
        <MaterialRecord key="m" material={material} />,
        ['General', 'Stock and planning', 'Typical analysis'],
      ],
      [
        <PartnerRecord key="p" role="customer" partner={customer} />,
        ['General', 'Address and contact'],
      ],
    ];
    for (const [page, titles] of cases) {
      show(page);
      expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(
        titles
      );
      for (const title of titles) {
        expect(within(card(title)).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
        // one row: four values (the Accounting card has three, as in the design)
        expect(cardValues(title)).toHaveLength(
          title === 'Typical analysis' ? 1 : title === 'Accounting' ? 3 : 4
        );
      }
      cleanup();
    }
    // the same card everywhere: one row of four columns (two by two on a phone), the page up to 1180 px
    expect(cssRule('.mdr-g4')).toContain('repeat(4, minmax(0, 1fr))');
    expect(css).toMatch(
      /@media \(max-width: 760px\) \{\s*\.mdr-g4 \{\s*grid-template-columns: repeat\(2/
    );
    expect(cssRule('.mdr-page')).toContain('max-width: 1180px');
    expect(cssRule('.mdr-page')).toContain('margin: 0 auto');
  });

  it('AC2: empty values read Not set in grey', () => {
    show(<CompanyRecord company={company} />);
    const vat = within(card('General')).getByText('Not set', { selector: 'dd' });
    expect(vat).toHaveClass('mdr-val--muted');
    expect(within(card('Address and contact')).getAllByText('Not set')).toHaveLength(2);
    expect(cssRule('.mdr-val--muted')).toContain('color: var(--muted)');
  });

  it('AC3: Edit turns only that card into a form with Cancel and Save inside; the others stay read-only', async () => {
    const user = userEvent.setup();
    show(<CompanyRecord company={company} />);
    await user.click(within(card('Address and contact')).getByRole('button', { name: 'Edit' }));
    const address = card('Address and contact');
    expect(address).toHaveClass('mdr-card--editing');
    expect(within(address).getByLabelText('Street')).toHaveValue(
      'Suite 2108, 21/F, Two Exchange Square'
    );
    expect(within(address).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(within(address).getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(within(address).queryByRole('button', { name: 'Edit' })).toBeNull();
    for (const other of ['General', 'Accounting']) {
      expect(within(card(other)).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
      expect(within(card(other)).queryByRole('textbox')).toBeNull();
      expect(card(other)).not.toHaveClass('mdr-card--editing');
    }
    expect(cssRule('.mdr-card--editing')).toContain('border-color: var(--brand)');
    await user.click(within(address).getByRole('button', { name: 'Cancel' }));
    expect(
      within(card('Address and contact')).getByRole('button', { name: 'Edit' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it("AC3: Save sends just that card's fields and closes the card", async () => {
    const user = userEvent.setup();
    show(<CompanyRecord company={company} />);
    await user.click(within(card('Address and contact')).getByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Phone'), '+852 1234 5678');
    await user.click(within(card('Address and contact')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    const fields = sent[0] ?? {};
    expect(fields).toMatchObject({
      intent: 'card',
      card: 'address',
      id: 'co_1',
      contactPhone: '+852 1234 5678',
      country: 'HK',
      city: 'Central',
    });
    // nothing from the General or Accounting cards travels with it
    for (const other of ['name', 'legalName', 'commercialName', 'contactPerson', 'vatNumber']) {
      expect(fields).not.toHaveProperty(other);
    }
    expect(fields).not.toHaveProperty('stockValuationMethod');
    expect(fields).not.toHaveProperty('reportingCurrency');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());
  });

  it('AC3: a server error stays in the card that holds the field', () => {
    show(
      <MaterialRecord
        material={material}
        errors={{ 'typicalAnalysis.0.percentage': 'A percentage is between 0 and 100' }}
      />
    );
    const analysis = card('Typical analysis');
    expect(within(analysis).getByText('A percentage is between 0 and 100')).toBeInTheDocument();
    expect(analysis).toHaveClass('mdr-card--editing');
    expect(card('General')).not.toHaveClass('mdr-card--editing');
    cleanup();
    show(
      <PartnerRecord
        role="vendor"
        partner={{ ...customer, role: 'vendor' }}
        errors={{ contactEmail: 'Enter a valid email address' }}
      />
    );
    expect(
      within(card('Address and contact')).getByText('Enter a valid email address')
    ).toBeInTheDocument();
    expect(card('General')).not.toHaveClass('mdr-card--editing');
  });

  it('AC4: the related records are cards; a company lists its plants and offers + New plant', async () => {
    const user = userEvent.setup();
    show(<CompanyRecord company={company} plants={[plant]} />);
    await user.click(screen.getByRole('tab', { name: 'Plants and storage locations' }));
    expect(screen.getByRole('link', { name: '+ New plant' })).toHaveAttribute(
      'href',
      '/master-data/plants/new?companyId=co_1'
    );
    const plantCard = card('Plant HK1');
    expect(
      within(plantCard).getByRole('heading', { level: 3, name: 'Hong Kong yard' })
    ).toBeInTheDocument();
    expect(
      within(plantCard)
        .getAllByRole('term')
        .map((t) => t.textContent)
    ).toEqual(['Code', 'Plant number', 'Address', 'Storage locations']);
    expect(within(plantCard).getByText('A1, B2')).toBeInTheDocument();
    expect(within(plantCard).getByRole('link', { name: 'Edit' })).toHaveAttribute(
      'href',
      '/master-data/plants/pl_1'
    );
  });

  it('AC4: a customer lists its contracts as cards; a material lists the contracts that use it', async () => {
    const user = userEvent.setup();
    show(<PartnerRecord role="customer" partner={customer} contracts={[contract]} />);
    await user.click(screen.getByRole('tab', { name: 'Contracts' }));
    const c = card('Contract SC000001');
    expect(within(c).getByRole('link', { name: 'SC000001' })).toHaveAttribute(
      'href',
      '/process/sales/contracts/c_1'
    );
    expect(within(c).getByRole('heading', { level: 3 }).textContent).toBe('SC000001 · Sales');
    expect(within(c).getByText('Open')).toBeInTheDocument();
    expect(
      within(c)
        .getAllByRole('term')
        .map((t) => t.textContent)
    ).toEqual(['Material', 'Period', 'Quantity', 'Delivered']);
    expect(within(c).getByText('01 Jan 2026 – 31 Dec 2026')).toBeInTheDocument();
    expect(within(c).getByText('1,200 mt')).toBeInTheDocument();
    cleanup();
    show(
      <MaterialRecord material={material} contracts={[{ ...contract, direction: 'purchase' }]} />
    );
    await user.click(screen.getByRole('tab', { name: 'Used in contracts' }));
    expect(within(card('Contract SC000001')).getByText('Vendor')).toBeInTheDocument();
    expect(
      within(card('Contract SC000001')).getByText('Traxys Far East Limited')
    ).toBeInTheDocument();
  });

  it('AC5: a material has a Metal select, payable metals as toggle chips, a Dangerous goods checkbox and a typical analysis table', async () => {
    const user = userEvent.setup();
    show(<MaterialRecord material={material} />);
    await user.click(within(card('General')).getByRole('button', { name: 'Edit' }));
    const metal = within(card('General')).getByRole('combobox', { name: 'Metal' });
    expect(metal.tagName).toBe('SELECT');
    expect(metal).toHaveValue('Nickel');
    const ni = within(card('General')).getByRole('checkbox', { name: 'Ni · Nickel' });
    expect(ni).toBeChecked();
    await user.click(within(card('General')).getByRole('checkbox', { name: 'Co · Cobalt' }));
    await user.click(within(card('General')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    // only the General card travels, with the chosen metals
    expect(sent[0]).toMatchObject({ card: 'general', payableMetals: 'Ni, Co' });
    expect(sent[0]).not.toHaveProperty('typicalAnalysis');
    expect(sent[0]).not.toHaveProperty('stockUom');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());

    await user.click(within(card('Stock and planning')).getByRole('button', { name: 'Edit' }));
    const dangerous = within(card('Stock and planning')).getByRole('checkbox', {
      name: /Dangerous goods/,
    });
    expect(dangerous).toBeDisabled();
    expect(dangerous).not.toBeChecked();
    await user.click(within(card('Stock and planning')).getByRole('button', { name: 'Cancel' }));

    await user.click(within(card('Typical analysis')).getByRole('button', { name: 'Edit' }));
    const analysis = card('Typical analysis');
    expect(within(analysis).getByRole('table')).toBeInTheDocument();
    expect(within(analysis).getByLabelText('Element 1')).toHaveValue('Ni');
    expect(within(analysis).getByLabelText('Basis 1')).toHaveValue('NDW');
    await user.click(within(analysis).getByRole('button', { name: '+ Add element' }));
    expect(within(analysis).getByLabelText('Element 2')).toHaveValue('');
    await user.type(within(analysis).getByLabelText('Element 2'), 'Co');
    await user.type(within(analysis).getByLabelText('Percentage 2'), '0.5');
    await user.click(within(analysis).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(JSON.parse(sent[1]?.typicalAnalysis ?? '[]')).toEqual([
      { element: 'Ni', percentage: '99.8', basis: 'NDW' },
      { element: 'Co', percentage: '0.5', basis: 'NDW' },
    ]);
  });

  it('AC6: inputs and selects are 44 px high, three to a row, and no placeholder looks like a value', () => {
    expect(
      cssRule('.mdr-f input,\n.mdr-f select,\n.mdr-table input,\n.mdr-table select')
    ).toContain('min-height: 44px');
    expect(cssRule('.mdr-g3')).toContain('repeat(3, minmax(0, 1fr))');
    // every edit form of every page: placeholders start with "e.g." or read "Optional"
    const forms: ReactNode[] = [
      <CompanyRecord key="c" company={null} />,
      <MaterialRecord key="m" material={null} />,
      <PartnerRecord key="p" role="vendor" partner={null} />,
    ];
    for (const form of forms) {
      show(form);
      const placeholders = [...document.querySelectorAll('input[placeholder]')].map((i) =>
        i.getAttribute('placeholder')
      );
      expect(placeholders.length).toBeGreaterThan(0);
      for (const p of placeholders) expect(p).toMatch(/^(e\.g\. |Optional$)/);
      cleanup();
    }
    show(<MaterialRecord material={null} />);
    expect(document.querySelector('[placeholder="M-0001"], [placeholder="750000"]')).toBeNull();
    expect(screen.getByLabelText('Min stock')).toHaveAttribute('placeholder', 'e.g. 750,000');
  });

  it('AC7: a country reads as its name with the code, in the card and in the select', async () => {
    const user = userEvent.setup();
    expect(countryLabel('HK')).toBe('Hong Kong (HK)');
    expect(countryOptions().find((o) => o.value === 'CH')?.label).toBe('Switzerland (CH)');
    show(<CompanyRecord company={company} />);
    expect(within(card('Address and contact')).getByText('Hong Kong (HK)')).toBeInTheDocument();
    expect(within(card('Address and contact')).queryByText('HK')).toBeNull();
    await user.click(within(card('Address and contact')).getByRole('button', { name: 'Edit' }));
    const country = within(card('Address and contact')).getByRole('combobox', { name: 'Country' });
    expect(country).toHaveValue('HK');
    expect(within(country).getByRole('option', { name: 'Hong Kong (HK)' })).toBeInTheDocument();
  });

  it('AC3: a card save lays its fields over the stored record, which the update API still accepts whole', () => {
    const phone = { contactPhone: '+852 1234 5678' };
    const merged = companyInput.parse({ ...companyFormValues(company), ...phone });
    expect(merged).toMatchObject({ name: 'Hedgile Limited', country: 'HK', ...phone });
    expect(merged.reportingCurrency).toBeNull();
    const vendorMerged = partnerInput.parse({ ...partnerFormValues(customer), ...phone });
    expect(vendorMerged).toMatchObject({ name: customer.name, country: 'HK', ...phone });
    const chosen = materialFields({ payableMetals: 'Ni, co' });
    expect(chosen).toEqual({ payableMetals: ['Ni', 'Co'] });
    expect(materialInput.parse({ ...materialBody(material), ...chosen })).toMatchObject({
      code: 'NI-CATH',
      payableMetals: ['Ni', 'Co'],
      typicalAnalysis: [{ element: 'Ni', percentage: '99.8', basis: 'NDW' }],
    });
  });

  it('AC2: the company summary line and the one-line address (with the old single line as fallback)', () => {
    expect(companySummary(company)).toBe('HK · WAVG · USD');
    expect(companySummary({ ...company, stockValuationMethod: null })).toBe('HK · USD');
    expect(companyAddress(company)).toBe(
      'Suite 2108, 21/F, Two Exchange Square, 8 Connaught Place, Central'
    );
    expect(
      companyAddress({
        ...company,
        addressLine1: null,
        addressLine2: null,
        city: null,
        address: 'Old one-line address',
      })
    ).toBe('Old one-line address');
  });
});

describe('the plant page (laid out like the other master data records)', () => {
  it('has the two-item menu, the company in the crumb and no page-level Save or Cancel', () => {
    show(<PlantRecord plant={plant} companies={[company]} />);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'General',
      'Storage locations',
    ]);
    expect(screen.getByRole('heading', { level: 1, name: 'Hong Kong yard' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hedgile Limited' })).toHaveAttribute(
      'href',
      '/master-data/companies/co_1?tab=plants'
    );
    expect(screen.queryByRole('button', { name: /Save changes|Cancel/ })).toBeNull();
    expect(cardValues('General').map((t) => t.textContent)).toEqual([
      'Company',
      'Code',
      'Plant number',
      'Address',
    ]);
  });

  it('edits General in its card and sends only the plant fields', async () => {
    const user = userEvent.setup();
    show(<PlantRecord plant={plant} companies={[company]} />);
    await user.click(within(card('General')).getByRole('button', { name: 'Edit' }));
    const description = within(card('General')).getByLabelText('Description');
    await user.clear(description);
    await user.type(description, 'Hong Kong trading plant');
    await user.click(within(card('General')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      intent: 'card',
      card: 'general',
      id: 'pl_1',
      code: 'HK1',
      description: 'Hong Kong trading plant',
    });
    expect(sent[0]).not.toHaveProperty('companyId');
  });

  it('lists storage locations as cards, edited in place', async () => {
    const user = userEvent.setup();
    show(<PlantRecord plant={plant} companies={[company]} />);
    await user.click(screen.getByRole('tab', { name: 'Storage locations' }));
    expect(card('Shed A')).toBeInTheDocument();
    expect(card('Shed B')).toBeInTheDocument();
    await user.click(within(card('Shed B')).getByRole('button', { name: 'Edit' }));
    const code = within(card('Shed B')).getByLabelText('Code');
    await user.clear(code);
    await user.type(code, 'B3');
    await user.click(within(card('Shed B')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ card: 'location:sl_2', id: 'pl_1', code: 'B3' });
    await waitFor(() => expect(card('Shed B')).not.toHaveClass('mdr-card--editing'));
  });

  it('adds a storage location in a new card on the same page', async () => {
    const user = userEvent.setup();
    show(<PlantRecord plant={plant} companies={[company]} />, '/?tab=locations');
    await user.click(screen.getByRole('button', { name: '+ Add storage location' }));
    const fresh = card('New storage location');
    await user.type(within(fresh).getByLabelText('Code'), 'C3');
    await user.type(within(fresh).getByLabelText('Description'), 'Shed C');
    await user.click(within(fresh).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      card: 'location:new',
      id: 'pl_1',
      code: 'C3',
      description: 'Shed C',
    });
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'New storage location' })).toBeNull()
    );
  });

  it('a new plant is one create form that starts with the company it came from', () => {
    show(<PlantRecord plant={null} companies={[company]} companyId="co_1" />);
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByLabelText('Company')).toHaveValue('co_1');
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute(
      'href',
      '/master-data/companies/co_1?tab=plants'
    );
    expect(screen.getByRole('button', { name: 'Create plant' })).toBeInTheDocument();
  });
});
