import { Form, useActionData } from 'react-router';
import type { Column } from '../ui/DataTable';
import { Field } from '../ui/Field';
import { FormSection } from '../ui/FormTemplate';
import { ListPage } from '../ui/ListPage';
import { RecordPage, tabsWithErrors } from '../ui/RecordPage';
import { partnerRules } from './list-view';
import { partnerAddress, partnerRoleLabels, type Partner, type PartnerRole } from './partners';

type Errors = Partial<Record<string, string>>;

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

/** The form fields of each tab, so an error on one of them marks its tab. */
export const partnerTabFields = {
  general: ['name', 'vatNumber'],
  address: ['addressLine1', 'addressLine2', 'postalCode', 'city', 'country'],
  contact: ['contactPerson', 'contactEmail', 'contactPhone'],
} as const;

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

/** One vendor or customer on a full-width record page: General, Address and Contact tabs. */
export function PartnerRecord({
  role,
  partner,
  errors = {},
}: {
  role: PartnerRole;
  partner: Partner | null;
  errors?: Errors;
}) {
  const labels = partnerRoleLabels[role];
  const singular = labels.singular;
  const base = partnersBase(role);
  const marked = tabsWithErrors(errors, partnerTabFields);
  const title = partner ? partner.name : `New ${singular}`;
  return (
    <Form method="post" id="partner-form" noValidate key={partner?.id ?? 'new'}>
      {partner && <input type="hidden" name="id" value={partner.id} />}
      <input type="hidden" name="role" value={role} />
      <RecordPage
        breadcrumb={[
          { label: 'Master data' },
          { label: labels.plural, to: base },
          { label: title },
        ]}
        title={title}
        listUrl={base}
        formId="partner-form"
        saveLabel={partner ? 'Save changes' : `Create ${singular}`}
        hasErrors={Object.keys(errors).length > 0}
        {...(partner
          ? {
              summary: [
                { label: 'Number', value: partner.number },
                { label: 'Country', value: partner.country ?? 'Not set' },
                { label: 'VAT number', value: partner.vatNumber ?? 'Not set' },
              ],
            }
          : {})}
        tabs={[
          { id: 'general', label: 'General', hasError: marked.has('general') },
          { id: 'address', label: 'Address', hasError: marked.has('address') },
          { id: 'contact', label: 'Contact', hasError: marked.has('contact') },
        ]}
        panel={(id) => {
          if (id === 'general') {
            return (
              <FormSection
                title="General"
                note={
                  partner
                    ? `The number ${partner.number} never changes; contracts refer to this ${singular} by its stable id.`
                    : `The number (${role === 'vendor' ? 'V' : 'C'}000001, ...) is generated when you save.`
                }
              >
                <Field
                  label="Name"
                  name="name"
                  defaultValue={partner?.name}
                  error={errors.name}
                  required
                />
                <Field
                  label="VAT number"
                  name="vatNumber"
                  defaultValue={partner?.vatNumber}
                  error={errors.vatNumber}
                />
              </FormSection>
            );
          }
          if (id === 'address') {
            return (
              <FormSection title="Address">
                <Field
                  label="Address line 1"
                  name="addressLine1"
                  defaultValue={partner?.addressLine1}
                  error={errors.addressLine1}
                />
                <Field
                  label="Address line 2"
                  name="addressLine2"
                  defaultValue={partner?.addressLine2}
                  error={errors.addressLine2}
                />
                <Field
                  label="Postal code"
                  name="postalCode"
                  defaultValue={partner?.postalCode}
                  error={errors.postalCode}
                />
                <Field label="City" name="city" defaultValue={partner?.city} error={errors.city} />
                <Field
                  label="Country (two-letter code)"
                  name="country"
                  defaultValue={partner?.country}
                  error={errors.country}
                  placeholder="CH"
                />
              </FormSection>
            );
          }
          return (
            <FormSection title="Contact">
              <Field
                label="Contact person"
                name="contactPerson"
                defaultValue={partner?.contactPerson}
                error={errors.contactPerson}
              />
              <Field
                label="Contact email"
                name="contactEmail"
                type="email"
                defaultValue={partner?.contactEmail}
                error={errors.contactEmail}
              />
              <Field
                label="Contact phone"
                name="contactPhone"
                defaultValue={partner?.contactPhone}
                error={errors.contactPhone}
              />
            </FormSection>
          );
        }}
      />
    </Form>
  );
}
