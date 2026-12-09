import { useState } from 'react';
import { Form, Link, useSearchParams } from 'react-router';
import { currencyOptions, effectiveReportingCurrency } from '../currencies/currencies';
import { Combobox } from '../ui/Combobox';
import type { Column } from '../ui/DataTable';
import { DataTable } from '../ui/DataTable';
import { Field } from '../ui/Field';
import { FormSection } from '../ui/FormTemplate';
import { ListPage, NewButton } from '../ui/ListPage';
import type { ListRules } from '../ui/list-view';
import { Lock } from '../ui/Lock';
import { initialTab, RecordPage, tabsWithErrors, type RecordTab } from '../ui/RecordPage';
import { stockValuationMethodOptions, type Company } from './companies';
import { CompanyDetails } from './CompanyDetails';
import type { Plant } from './plants';

type Errors = Partial<Record<string, string>>;

export const COMPANIES_URL = '/master-data/companies';
export const PLANTS_URL = '/master-data/plants';

export type CompanyRow = Company & { createdAt: string };

const valuationOptions = stockValuationMethodOptions.map((v) => ({ value: v, label: v }));

/** "country · stock valuation · base currency" */
export function companySummary(c: Company): string {
  return [c.country, c.stockValuationMethod, c.baseCurrency].filter(Boolean).join(' · ');
}

/** Newest first by the creation time of the company (name breaks a tie). */
export const companyRules: ListRules<CompanyRow> = {
  searchText: (c) => [c.name, c.legalName, c.commercialName, c.city, c.country, c.vatNumber],
  selects: { country: (c) => c.country, valuation: (c) => c.stockValuationMethod },
  dateOf: (c) => c.createdAt,
  stampOf: (c) => c.name,
};

/** The form fields of each tab, so an error on one of them marks its tab. */
export const companyTabFields = {
  general: [
    'name',
    'legalName',
    'commercialName',
    'vatNumber',
    'registrationNumber',
    'website',
    'stockValuationMethod',
  ],
  address: [
    'addressLine1',
    'addressLine2',
    'postalCode',
    'city',
    'stateProvince',
    'country',
    'address',
    'contactPerson',
    'contactEmail',
    'contactPhone',
  ],
  currencies: ['reportingCurrency'],
} as const;

/** The Companies list of the standard: 10 most recent, search, country and valuation filters. */
export function CompaniesList({ companies }: { companies: CompanyRow[] }) {
  const columns: Column<CompanyRow>[] = [
    { key: 'name', header: 'Name', primary: true, render: (c) => c.name },
    { key: 'country', header: 'Country', render: (c) => c.country ?? '' },
    { key: 'valuation', header: 'Stock valuation', render: (c) => c.stockValuationMethod ?? '' },
    { key: 'base', header: 'Base currency', render: (c) => c.baseCurrency },
    {
      key: 'reporting',
      header: 'Reporting currency',
      render: (c) => effectiveReportingCurrency(c).code,
    },
  ];
  return (
    <ListPage
      list="companies"
      breadcrumb={[{ label: 'Master data' }, { label: 'Companies' }]}
      title="Companies"
      noun={{ singular: 'company', plural: 'companies' }}
      summary={(rows) => (
        <>
          {rows.length} {rows.length === 1 ? 'company' : 'companies'} ·{' '}
          <Link to={PLANTS_URL}>Plants and storage locations</Link>
        </>
      )}
      newTo={`${COMPANIES_URL}/new`}
      newLabel="New company"
      rows={companies}
      rules={companyRules}
      selects={[
        {
          key: 'country',
          label: 'Country',
          allLabel: 'All countries',
          pick: (c) => (c.country ? { value: c.country, label: c.country } : null),
        },
        {
          key: 'valuation',
          label: 'Stock valuation',
          allLabel: 'All methods',
          pick: (c) =>
            c.stockValuationMethod
              ? { value: c.stockValuationMethod, label: c.stockValuationMethod }
              : null,
        },
      ]}
      search={{ label: 'Search companies', placeholder: 'Name, city or VAT number' }}
      caption="Companies"
      columns={columns}
      rowKey={(c) => c.id}
      rowHref={(c) => `${COMPANIES_URL}/${c.id}`}
      emptyHint="The legal entities Hedgile keeps books for, with their valuation method and currencies."
    />
  );
}

/** The plants of one company with a link to add one (read-only here: a plant has its own page). */
function PlantsTab({ company, plants }: { company: Company; plants: Plant[] }) {
  const columns: Column<Plant>[] = [
    { key: 'code', header: 'Plant', primary: true, render: (p) => p.code },
    { key: 'description', header: 'Description', render: (p) => p.description },
    {
      key: 'locations',
      header: 'Storage locations',
      render: (p) => p.storageLocations.map((l) => l.code).join(', '),
    },
  ];
  return (
    <section className="form-section" aria-label="Plants and storage locations">
      <div className="form-section__head">
        <h2>Plants and storage locations</h2>
        <div className="form-section__aside">
          <NewButton to={`${PLANTS_URL}/new?companyId=${company.id}`}>New plant</NewButton>
        </div>
      </div>
      <DataTable
        caption={`Plants of ${company.name}`}
        columns={columns}
        rows={plants}
        rowKey={(p) => p.id}
        rowHref={(p) => `${PLANTS_URL}/${p.id}`}
        empty="No plants yet for this company."
      />
    </section>
  );
}

/**
 * One company on a full-width record page. A saved company opens on Overview (the read-only
 * summary) and has the Plants tab; a new one has General, Address and contact, Currencies and a
 * locked Plants tab. `?tab=currencies` opens a tab directly.
 */
export function CompanyRecord({
  company,
  attachments = [],
  plants = [],
  errors = {},
}: {
  company: Company | null;
  attachments?: { id: string; filename: string }[];
  plants?: Plant[];
  errors?: Errors;
}) {
  const marked = tabsWithErrors(errors, companyTabFields);
  const title = company ? company.name : 'New company';
  const [params] = useSearchParams();
  const tabs: RecordTab[] = [
    ...(company ? [{ id: 'overview', label: 'Overview' }] : []),
    { id: 'general', label: 'General', hasError: marked.has('general') },
    { id: 'address', label: 'Address and contact', hasError: marked.has('address') },
    { id: 'currencies', label: 'Currencies', hasError: marked.has('currencies') },
    { id: 'plants', label: 'Plants and storage locations', locked: !company },
  ];
  const [active, setActive] = useState(() => initialTab(tabs, params.get('tab')));
  const reporting = company ? effectiveReportingCurrency(company).code : undefined;
  return (
    <Form method="post" id="company-form" noValidate key={company?.id ?? 'new'}>
      {company && <input type="hidden" name="id" value={company.id} />}
      {company?.address && <input type="hidden" name="address" value={company.address} />}
      <RecordPage
        breadcrumb={[
          { label: 'Master data' },
          { label: 'Companies', to: COMPANIES_URL },
          { label: title },
        ]}
        title={title}
        listUrl={COMPANIES_URL}
        formId="company-form"
        saveLabel={company ? 'Save changes' : 'Create company'}
        hasErrors={Object.keys(errors).length > 0}
        {...(company
          ? {
              summary: [
                { label: 'Country', value: company.country ?? 'Not set' },
                { label: 'Stock valuation', value: company.stockValuationMethod ?? 'Not set' },
                { label: 'Base currency', value: company.baseCurrency },
                { label: 'Reporting currency', value: reporting ?? '' },
              ],
            }
          : {})}
        tabs={tabs}
        activeTab={active}
        onTabChange={setActive}
        lockedNote="Plants and storage locations open once the company is saved."
        panel={(id) => {
          if (id === 'overview' && company) {
            return <CompanyDetails company={company} attachments={attachments} />;
          }
          if (id === 'general') {
            return (
              <FormSection title="General">
                <Field
                  label="Name"
                  name="name"
                  defaultValue={company?.name}
                  error={errors.name}
                  required
                />
                <Field
                  label="Legal name"
                  name="legalName"
                  defaultValue={company?.legalName}
                  error={errors.legalName}
                />
                <Field
                  label="Commercial name"
                  name="commercialName"
                  defaultValue={company?.commercialName}
                  error={errors.commercialName}
                />
                <Field
                  label="VAT number"
                  name="vatNumber"
                  defaultValue={company?.vatNumber}
                  error={errors.vatNumber}
                />
                <Field
                  label="Registration number"
                  name="registrationNumber"
                  defaultValue={company?.registrationNumber}
                  error={errors.registrationNumber}
                />
                <Field
                  label="Website"
                  name="website"
                  defaultValue={company?.website}
                  error={errors.website}
                />
                <div>
                  <Combobox
                    label="Stock valuation method"
                    name="stockValuationMethod"
                    options={valuationOptions}
                    defaultValue={company?.stockValuationMethod ?? undefined}
                  />
                  {errors.stockValuationMethod && (
                    <p className="field__error">{errors.stockValuationMethod}</p>
                  )}
                </div>
              </FormSection>
            );
          }
          if (id === 'address') {
            return (
              <>
                <FormSection title="Address">
                  <Field
                    label="Address line 1"
                    name="addressLine1"
                    defaultValue={company?.addressLine1}
                    error={errors.addressLine1}
                  />
                  <Field
                    label="Address line 2"
                    name="addressLine2"
                    defaultValue={company?.addressLine2}
                    error={errors.addressLine2}
                  />
                  <Field
                    label="Postal code"
                    name="postalCode"
                    defaultValue={company?.postalCode}
                    error={errors.postalCode}
                  />
                  <Field
                    label="City"
                    name="city"
                    defaultValue={company?.city}
                    error={errors.city}
                  />
                  <Field
                    label="State or region"
                    name="stateProvince"
                    defaultValue={company?.stateProvince}
                    error={errors.stateProvince}
                  />
                  <Field
                    label="Country (two letters)"
                    name="country"
                    defaultValue={company?.country}
                    error={errors.country}
                    placeholder="HK"
                  />
                </FormSection>
                <FormSection title="Contact">
                  <Field
                    label="Contact person"
                    name="contactPerson"
                    defaultValue={company?.contactPerson}
                    error={errors.contactPerson}
                  />
                  <Field
                    label="Contact email"
                    name="contactEmail"
                    type="email"
                    defaultValue={company?.contactEmail}
                    error={errors.contactEmail}
                  />
                  <Field
                    label="Contact phone"
                    name="contactPhone"
                    defaultValue={company?.contactPhone}
                    error={errors.contactPhone}
                  />
                </FormSection>
              </>
            );
          }
          if (id === 'currencies') {
            return (
              <FormSection
                title="Currencies"
                note="The reporting currency follows the base currency until you choose another one."
              >
                <div className="field">
                  <span className="field__label">Base currency</span>
                  <p className="inline-actions">
                    {company?.baseCurrency ?? 'USD'}
                    <Link
                      to="/settings/currencies"
                      className="icon-link"
                      title="Base currency is set in Settings > Currencies"
                    >
                      <Lock label="Base currency is set in Settings > Currencies" />
                    </Link>
                  </p>
                </div>
                <div>
                  <Combobox
                    label="Reporting currency"
                    name="reportingCurrency"
                    options={currencyOptions}
                    defaultValue={reporting}
                  />
                  {errors.reportingCurrency && (
                    <p className="field__error">{errors.reportingCurrency}</p>
                  )}
                </div>
              </FormSection>
            );
          }
          return company ? <PlantsTab company={company} plants={plants} /> : null;
        }}
      />
    </Form>
  );
}
