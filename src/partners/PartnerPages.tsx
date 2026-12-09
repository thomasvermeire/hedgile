import { useState } from 'react';
import { useActionData } from 'react-router';
import { ContractCards } from '../master-data/ContractCards';
import type { RelatedContract } from '../master-data/related-contracts';
import { countryLabel, countryOptions } from '../ui/countries';
import type { Column } from '../ui/DataTable';
import { ListPage } from '../ui/ListPage';
import {
  CardField,
  CardSelect,
  CardStack,
  CreateForm,
  InfoCard,
  RecordHeader,
  RecordMenu,
  RecordPageShell,
  type Errors,
} from '../ui/RecordCards';
import { tabsWithErrors } from '../ui/RecordPage';
import { partnerRules } from './list-view';
import { partnerAddress, partnerRoleLabels, type Partner, type PartnerRole } from './partners';

/** The `errors` of a route action's result, if it failed. */
export function actionErrors(data: ReturnType<typeof useActionData>): Errors | undefined {
  if (data && typeof data === 'object' && 'errors' in data) {
    return (data as { errors: Errors }).errors;
  }
  return undefined;
}

export function partnersBase(role: PartnerRole): string {
  return `/master-data/${partnerRoleLabels[role].plural.toLowerCase()}`;
}

/** The form fields of each card, so an error on one of them opens that card. */
export const partnerCardFields = {
  general: ['name', 'vatNumber', 'contactPerson'],
  address: [
    'addressLine1',
    'addressLine2',
    'postalCode',
    'city',
    'country',
    'contactEmail',
    'contactPhone',
  ],
} as const;

type CardId = keyof typeof partnerCardFields;

/** Everything the update API takes, from the stored partner: a card's Save lays its fields over this. */
export function partnerFormValues(p: Partner): Record<string, string> {
  return {
    name: p.name,
    vatNumber: p.vatNumber ?? '',
    contactPerson: p.contactPerson ?? '',
    addressLine1: p.addressLine1 ?? '',
    addressLine2: p.addressLine2 ?? '',
    city: p.city ?? '',
    postalCode: p.postalCode ?? '',
    country: p.country ?? '',
    contactEmail: p.contactEmail ?? '',
    contactPhone: p.contactPhone ?? '',
  };
}

/** Street, second line, postal code and city on one line (no country: it has its own value). */
export function partnerStreetAndCity(p: Partner): string {
  return [p.addressLine1, p.addressLine2, [p.postalCode, p.city].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');
}

/** Vendors or customers: the list of the standard (10 most recent, search, country filter, New button). */
export function PartnersList({ role, partners }: { role: PartnerRole; partners: Partner[] }) {
  const labels = partnerRoleLabels[role];
  const base = partnersBase(role);
  const plural = labels.plural.toLowerCase();
  const columns: Column<Partner>[] = [
    { key: 'number', header: 'Number ↓', primary: true, render: (p) => p.number },
    { key: 'name', header: 'Name', render: (p) => p.name },
    { key: 'country', header: 'Country', render: (p) => p.country ?? '' },
    { key: 'address', header: 'Address', render: (p) => partnerAddress(p) },
    { key: 'contact', header: 'Contact', render: (p) => p.contactPerson ?? '' },
  ];
  return (
    <ListPage
      list={`partners-${role}`}
      breadcrumb={[{ label: 'Master data' }, { label: labels.plural }]}
      title={labels.plural}
      noun={{ singular: labels.singular, plural }}
      summary={(rows) => `${rows.length} ${rows.length === 1 ? labels.singular : plural}`}
      newTo={`${base}/new`}
      newLabel={`New ${labels.singular}`}
      rows={partners}
      rules={partnerRules}
      selects={[
        {
          key: 'country',
          label: 'Country',
          allLabel: 'All countries',
          pick: (p) => (p.country ? { value: p.country, label: p.country } : null),
        },
      ]}
      search={{ label: `Search ${plural}`, placeholder: 'Number, name or city' }}
      caption={labels.plural}
      columns={columns}
      rowKey={(p) => p.id}
      rowHref={(p) => `${base}/${p.id}`}
      emptyHint={`A ${labels.singular} is picked on a contract by its stable id.`}
    />
  );
}

function partnerEdit(card: CardId, p: Partner | null, errors: Errors) {
  if (card === 'general') {
    return (
      <>
        {p && (
          <CardField
            label="Number"
            name="number"
            defaultValue={p.number}
            disabled
            hint="Never changes; contracts refer to it"
          />
        )}
        <CardField label="Name" name="name" defaultValue={p?.name} error={errors.name} />
        <CardField
          label="VAT number"
          name="vatNumber"
          defaultValue={p?.vatNumber}
          placeholder="Optional"
          error={errors.vatNumber}
        />
        <CardField
          label="Contact person"
          name="contactPerson"
          defaultValue={p?.contactPerson}
          placeholder="Optional"
          error={errors.contactPerson}
        />
      </>
    );
  }
  return (
    <>
      <CardField
        label="Street"
        name="addressLine1"
        defaultValue={p?.addressLine1}
        placeholder="e.g. 12 Harbour Road"
        error={errors.addressLine1}
      />
      <CardField
        label="Street line 2"
        name="addressLine2"
        defaultValue={p?.addressLine2}
        placeholder="Optional"
        error={errors.addressLine2}
      />
      <CardField
        label="City"
        name="city"
        defaultValue={p?.city}
        placeholder="e.g. Zug"
        error={errors.city}
      />
      <CardField
        label="Postal code"
        name="postalCode"
        defaultValue={p?.postalCode}
        placeholder="Optional"
        error={errors.postalCode}
      />
      <CardSelect
        label="Country"
        name="country"
        defaultValue={p?.country}
        options={countryOptions(p?.country)}
        blank="Choose a country"
        error={errors.country}
      />
      <CardField
        label="Email"
        name="contactEmail"
        type="email"
        defaultValue={p?.contactEmail}
        placeholder="Optional"
        error={errors.contactEmail}
      />
      <CardField
        label="Phone"
        name="contactPhone"
        defaultValue={p?.contactPhone}
        placeholder="Optional"
        error={errors.contactPhone}
      />
    </>
  );
}

const cardTitles: Record<CardId, string> = { general: 'General', address: 'Address and contact' };

/**
 * One vendor or customer on a full-width record page: the menu General / Contracts. General stacks
 * two cards (General, Address and contact); Edit opens one of them as a form. A new partner is one
 * create form with both cards open.
 */
export function PartnerRecord({
  role,
  partner,
  contracts = [],
  errors = {},
}: {
  role: PartnerRole;
  partner: Partner | null;
  contracts?: RelatedContract[];
  errors?: Errors;
}) {
  const labels = partnerRoleLabels[role];
  const singular = labels.singular;
  const base = partnersBase(role);
  const firstError = [...tabsWithErrors(errors, partnerCardFields)][0] ?? null;
  const [editing, setEditing] = useState<string | null>(firstError);
  const [menu, setMenu] = useState<'general' | 'related'>('general');
  const cards = Object.keys(partnerCardFields) as CardId[];

  if (!partner) {
    return (
      <RecordPageShell>
        <RecordHeader section={labels.plural} sectionUrl={base} title={`New ${singular}`} />
        <CreateForm
          formId="partner-form"
          createLabel={`Create ${singular}`}
          cancelTo={base}
          hasErrors={Object.keys(errors).length > 0}
        >
          <input type="hidden" name="role" value={role} />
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
              edit={(shown) => partnerEdit(card, null, shown)}
            />
          ))}
          <p className="muted">
            The number ({role === 'vendor' ? 'V' : 'C'}000001, ...) is generated when you save.
          </p>
        </CreateForm>
      </RecordPageShell>
    );
  }
  const values = {
    general: [
      { label: 'Number', value: partner.number },
      { label: 'Name', value: partner.name },
      { label: 'VAT number', value: partner.vatNumber },
      { label: 'Contact person', value: partner.contactPerson },
    ],
    address: [
      { label: 'Address', value: partnerStreetAndCity(partner) },
      { label: 'Country', value: countryLabel(partner.country) },
      { label: 'Email', value: partner.contactEmail },
      { label: 'Phone', value: partner.contactPhone },
    ],
  };
  return (
    <RecordPageShell>
      <RecordHeader
        section={labels.plural}
        sectionUrl={base}
        title={partner.name}
        code={partner.number}
      />
      <RecordMenu
        label={role === 'vendor' ? 'Vendor' : 'Customer'}
        related="Contracts"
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
              recordId={partner.id}
              values={values[card]}
              editing={editing === card}
              onEdit={() => setEditing(card)}
              onClose={() => setEditing(null)}
              errors={editing === card ? errors : {}}
              edit={(shown) => partnerEdit(card, partner, shown)}
            />
          ))}
        </CardStack>
      ) : (
        <ContractCards
          contracts={contracts}
          show="material"
          empty={`No contracts with this ${singular} yet.`}
        />
      )}
    </RecordPageShell>
  );
}
