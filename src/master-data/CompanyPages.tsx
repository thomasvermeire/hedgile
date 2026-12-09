import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { currencyCodes, effectiveReportingCurrency } from '../currencies/currencies';
import { countryLabel, countryOptions } from '../ui/countries';
import type { Column } from '../ui/DataTable';
import { ListPage } from '../ui/ListPage';
import type { ListRules } from '../ui/list-view';
import { Lock } from '../ui/Lock';
import {
  CardField,
  type CardValue,
  CardSelect,
  CardStack,
  CreateForm,
  InfoCard,
  RecordHeader,
  RecordMenu,
  RecordPageShell,
  RelatedCard,
  type Errors,
} from '../ui/RecordCards';
import { tabsWithErrors } from '../ui/RecordPage';
import { stockValuationMeanings, stockValuationMethodOptions, type Company } from './companies';
import type { Plant } from './plants';

export const COMPANIES_URL = '/master-data/companies';
export const PLANTS_URL = '/master-data/plants';

export type CompanyRow = Company & { createdAt: string };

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

/** The form fields of each card, so an error on one of them opens that card. */
export const companyCardFields = {
  general: [
    'name',
    'legalName',
    'commercialName',
    'contactPerson',
    'vatNumber',
    'registrationNumber',
    'website',
  ],
  address: [
    'addressLine1',
    'addressLine2',
    'postalCode',
    'city',
    'stateProvince',
    'country',
    'address',
    'contactEmail',
    'contactPhone',
  ],
  accounting: ['stockValuationMethod', 'reportingCurrency'],
} as const;

type CardId = keyof typeof companyCardFields;

const cardTitles: Record<CardId, string> = {
  general: 'General',
  address: 'Address and contact',
  accounting: 'Accounting',
};

/**
 * Everything the update API takes, from the stored company (empty text for what is not set): a
 * card's Save sends only its own fields and the route lays them over this.
 */
export function companyFormValues(c: Company): Record<string, string> {
  return {
    name: c.name,
    legalName: c.legalName ?? '',
    commercialName: c.commercialName ?? '',
    country: c.country ?? '',
    vatNumber: c.vatNumber ?? '',
    registrationNumber: c.registrationNumber ?? '',
    addressLine1: c.addressLine1 ?? '',
    addressLine2: c.addressLine2 ?? '',
    city: c.city ?? '',
    postalCode: c.postalCode ?? '',
    stateProvince: c.stateProvince ?? '',
    website: c.website ?? '',
    contactPerson: c.contactPerson ?? '',
    contactEmail: c.contactEmail ?? '',
    contactPhone: c.contactPhone ?? '',
    stockValuationMethod: c.stockValuationMethod ?? '',
    reportingCurrency: c.reportingCurrency ?? '',
    address: c.address ?? '',
  };
}

/** One line: street, second line, postal code and city, region; the old one-line address as fallback. */
export function companyAddress(c: Company): string {
  const place = [[c.postalCode, c.city].filter(Boolean).join(' '), c.stateProvince]
    .filter(Boolean)
    .join(', ');
  const line = [c.addressLine1, c.addressLine2, place].filter(Boolean).join(', ');
  return line || c.address || '';
}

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

const valuationChoices = stockValuationMethodOptions.map((v) => ({
  value: v,
  label: `${v} · ${stockValuationMeanings[v]}`,
}));
const currencyChoices = currencyCodes.map((code) => ({ value: code, label: code }));

/** The Plants and storage locations menu item: a card per plant and "+ New plant". */
function PlantsPane({ company, plants }: { company: Company; plants: Plant[] }) {
  return (
    <CardStack>
      <div className="mdr-toolbar">
        <Link to={`${PLANTS_URL}/new?companyId=${company.id}`} className="mdr-button">
          + New plant
        </Link>
      </div>
      {plants.length === 0 && <p className="muted">No plants yet for this company.</p>}
      {plants.map((p) => (
        <RelatedCard
          key={p.id}
          label={`Plant ${p.code}`}
          title={p.description}
          aside={
            <Link to={`${PLANTS_URL}/${p.id}`} className="mdr-button mdr-button--small">
              Edit
            </Link>
          }
          values={[
            { label: 'Code', value: p.code },
            { label: 'Plant number', value: String(p.internalNumber) },
            { label: 'Address', value: p.address },
            { label: 'Storage locations', value: p.storageLocations.map((l) => l.code).join(', ') },
          ]}
        />
      ))}
    </CardStack>
  );
}

/** The fields of each card; `c` is the stored company (null on the create form). */
function companyEdit(card: CardId, c: Company | null, errors: Errors) {
  if (card === 'general') {
    return (
      <>
        <CardField label="Name" name="name" defaultValue={c?.name} error={errors.name} />
        <CardField
          label="Legal name"
          name="legalName"
          defaultValue={c?.legalName}
          placeholder="Optional"
          error={errors.legalName}
        />
        <CardField
          label="Commercial name"
          name="commercialName"
          defaultValue={c?.commercialName}
          placeholder="Optional"
          error={errors.commercialName}
        />
        <CardField
          label="Contact person"
          name="contactPerson"
          defaultValue={c?.contactPerson}
          placeholder="Optional"
          error={errors.contactPerson}
        />
        <CardField
          label="VAT number"
          name="vatNumber"
          defaultValue={c?.vatNumber}
          placeholder="Optional"
          error={errors.vatNumber}
        />
        <CardField
          label="Registration number"
          name="registrationNumber"
          defaultValue={c?.registrationNumber}
          placeholder="Optional"
          error={errors.registrationNumber}
        />
        <CardField
          label="Website"
          name="website"
          defaultValue={c?.website}
          placeholder="Optional"
          error={errors.website}
        />
      </>
    );
  }
  if (card === 'address') {
    return (
      <>
        <CardField
          label="Street"
          name="addressLine1"
          defaultValue={c?.addressLine1}
          placeholder="e.g. 12 Harbour Road"
          error={errors.addressLine1}
        />
        <CardField
          label="Street line 2"
          name="addressLine2"
          defaultValue={c?.addressLine2}
          placeholder="Optional"
          error={errors.addressLine2}
        />
        <CardField
          label="City"
          name="city"
          defaultValue={c?.city}
          placeholder="e.g. Central"
          error={errors.city}
        />
        <CardField
          label="Postal code"
          name="postalCode"
          defaultValue={c?.postalCode}
          placeholder="Optional"
          error={errors.postalCode}
        />
        <CardField
          label="State or region"
          name="stateProvince"
          defaultValue={c?.stateProvince}
          placeholder="Optional"
          error={errors.stateProvince}
        />
        <CardSelect
          label="Country"
          name="country"
          defaultValue={c?.country}
          options={countryOptions(c?.country)}
          blank="Choose a country"
          error={errors.country}
        />
        <CardField
          label="Email"
          name="contactEmail"
          type="email"
          defaultValue={c?.contactEmail}
          placeholder="Optional"
          error={errors.contactEmail}
        />
        <CardField
          label="Phone"
          name="contactPhone"
          defaultValue={c?.contactPhone}
          placeholder="Optional"
          error={errors.contactPhone}
        />
      </>
    );
  }
  return (
    <>
      <CardSelect
        label="Stock valuation"
        name="stockValuationMethod"
        defaultValue={c?.stockValuationMethod}
        options={valuationChoices}
        blank="Choose a method"
        error={errors.stockValuationMethod}
      />
      <CardSelect
        label="Base currency"
        name="baseCurrency"
        defaultValue={c?.baseCurrency ?? 'USD'}
        options={currencyChoices}
        disabled
        hint="Fixed once postings exist"
      />
      <CardSelect
        label="Reporting currency"
        name="reportingCurrency"
        defaultValue={c ? effectiveReportingCurrency(c).code : 'USD'}
        options={currencyChoices}
        error={errors.reportingCurrency}
      />
    </>
  );
}

/**
 * One company on a full-width record page: the menu General / Plants and storage locations. General
 * stacks three cards (General, Address and contact, Accounting); Edit opens one of them as a form.
 * A new company is one create form with the same three cards open.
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
  const [params] = useSearchParams();
  const firstError = [...tabsWithErrors(errors, companyCardFields)][0] ?? null;
  const [editing, setEditing] = useState<string | null>(firstError);
  const [menu, setMenu] = useState<'general' | 'related'>(
    params.get('tab') === 'plants' ? 'related' : 'general'
  );
  const cards = Object.keys(companyCardFields) as CardId[];

  if (!company) {
    return (
      <RecordPageShell>
        <RecordHeader section="Companies" sectionUrl={COMPANIES_URL} title="New company" />
        <CreateForm
          formId="company-form"
          createLabel="Create company"
          cancelTo={COMPANIES_URL}
          hasErrors={Object.keys(errors).length > 0}
        >
          {cards.map((card) => (
            <InfoCard
              key={card}
              cardId={card}
              title={cardTitles[card]}
              values={[]}
              editing
              create
              onEdit={() => undefined}
              onClose={() => undefined}
              errors={errors}
              edit={(shown) => companyEdit(card, null, shown)}
            />
          ))}
        </CreateForm>
      </RecordPageShell>
    );
  }

  const values: Record<CardId, CardValue[]> = {
    general: [
      { label: 'Legal name', value: company.legalName },
      { label: 'Commercial name', value: company.commercialName },
      { label: 'Contact person', value: company.contactPerson },
      {
        label: 'VAT / registration number',
        value: [company.vatNumber, company.registrationNumber].filter(Boolean).join(' · '),
      },
    ],
    address: [
      { label: 'Address', value: companyAddress(company) },
      { label: 'Country', value: countryLabel(company.country) },
      { label: 'Email', value: company.contactEmail },
      { label: 'Phone', value: company.contactPhone },
    ],
    accounting: [
      {
        label: 'Stock valuation',
        value: company.stockValuationMethod
          ? `${company.stockValuationMethod} · ${stockValuationMeanings[company.stockValuationMethod]}`
          : null,
      },
      {
        label: 'Base currency',
        value: (
          <>
            {company.baseCurrency}
            <span className="mdr-chip">
              <Lock label="Base currency is set in Settings > Currencies" />
              Fixed
            </span>
          </>
        ),
      },
      { label: 'Reporting currency', value: effectiveReportingCurrency(company).code },
    ],
  };
  return (
    <RecordPageShell>
      <RecordHeader section="Companies" sectionUrl={COMPANIES_URL} title={company.name} />
      <RecordMenu
        label="Company"
        related="Plants and storage locations"
        active={menu}
        onChange={(id) => {
          setMenu(id);
          setEditing(null);
        }}
        errorOn={menu === 'related' && firstError !== null}
      />
      {menu === 'general' ? (
        <CardStack>
          {cards.map((card) => (
            <InfoCard
              key={card}
              cardId={card}
              title={cardTitles[card]}
              recordId={company.id}
              values={values[card]}
              editing={editing === card}
              onEdit={() => setEditing(card)}
              onClose={() => setEditing(null)}
              errors={editing === card ? errors : {}}
              edit={(shown) => companyEdit(card, company, shown)}
            />
          ))}
          {attachments.length > 0 && (
            <InfoCard
              cardId="documents"
              title="Documents"
              readOnly
              editing={false}
              onEdit={() => undefined}
              onClose={() => undefined}
              edit={() => null}
              values={[
                {
                  label: 'Files',
                  value: attachments.map((a) => (
                    <a
                      key={a.id}
                      href={`/attachments/${a.id}`}
                      className="attachment"
                      target="_blank"
                      rel="noreferrer"
                    >
                      {a.filename}
                    </a>
                  )),
                },
              ]}
            />
          )}
        </CardStack>
      ) : (
        <PlantsPane company={company} plants={plants} />
      )}
    </RecordPageShell>
  );
}
