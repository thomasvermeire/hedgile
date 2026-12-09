import { Form } from 'react-router';
import { Combobox } from '../ui/Combobox';
import { DataTable, type Column } from '../ui/DataTable';
import { Field } from '../ui/Field';
import { FormPage } from '../ui/FormPage';
import { FormSection } from '../ui/FormTemplate';
import { NewButton } from '../ui/ListPage';
import { PageHeader } from '../ui/PageHeader';
import { RecordPage, tabsWithErrors } from '../ui/RecordPage';
import { COMPANIES_URL, PLANTS_URL } from './CompanyPages';
import type { Company } from './companies';
import type { Plant, StorageLocation } from './plants';

type Errors = Partial<Record<string, string>>;

export const plantTabFields = {
  general: ['companyId', 'code', 'description', 'address'],
  locations: [],
} as const;

/** Plants and storage locations: every plant of the organisation, each opening its own page. */
export function PlantsList({ plants, companies }: { plants: Plant[]; companies: Company[] }) {
  const companyName = (id: string) => companies.find((c) => c.id === id)?.name ?? id;
  const columns: Column<Plant>[] = [
    { key: 'code', header: 'Plant', primary: true, render: (p) => p.code },
    { key: 'description', header: 'Description', render: (p) => p.description },
    { key: 'company', header: 'Company', render: (p) => companyName(p.companyId) },
    {
      key: 'locations',
      header: 'Storage locations',
      render: (p) => p.storageLocations.map((l) => l.code).join(', '),
    },
  ];
  return (
    <div className="list-page">
      <PageHeader
        breadcrumb={[
          { label: 'Master data' },
          { label: 'Companies', to: COMPANIES_URL },
          { label: 'Plants and storage locations' },
        ]}
        title="Plants and storage locations"
        action={<NewButton to={`${PLANTS_URL}/new`}>New plant</NewButton>}
      >
        {plants.length} {plants.length === 1 ? 'plant' : 'plants'}
      </PageHeader>
      <DataTable
        caption="Plants"
        columns={columns}
        rows={plants}
        rowKey={(p) => p.id}
        rowHref={(p) => `${PLANTS_URL}/${p.id}`}
        empty="No plants yet. Use New plant to add one."
      />
    </div>
  );
}

/** One plant on a full-width record page: General, and the plant's storage locations (once saved). */
export function PlantRecord({
  plant,
  companies,
  companyId,
  errors = {},
}: {
  plant: Plant | null;
  companies: Company[];
  /** The company a new plant starts with (`?companyId=` from the company page). */
  companyId?: string | null;
  errors?: Errors;
}) {
  const marked = tabsWithErrors(errors, plantTabFields);
  const title = plant ? `${plant.code} · ${plant.description}` : 'New plant';
  const company = plant ? companies.find((c) => c.id === plant.companyId) : undefined;
  const locationColumns: Column<StorageLocation>[] = [
    { key: 'code', header: 'Code', primary: true, render: (l) => l.code },
    { key: 'description', header: 'Description', render: (l) => l.description },
  ];
  return (
    <Form method="post" id="plant-form" noValidate key={plant?.id ?? 'new'}>
      {plant && <input type="hidden" name="id" value={plant.id} />}
      <RecordPage
        breadcrumb={[
          { label: 'Master data' },
          { label: 'Plants and storage locations', to: PLANTS_URL },
          { label: title },
        ]}
        title={title}
        listUrl={PLANTS_URL}
        formId="plant-form"
        saveLabel={plant ? 'Save changes' : 'Create plant'}
        hasErrors={Object.keys(errors).length > 0}
        {...(plant
          ? {
              summary: [
                { label: 'Company', value: company?.name ?? plant.companyId },
                { label: 'Plant number', value: String(plant.internalNumber) },
                { label: 'Storage locations', value: String(plant.storageLocations.length) },
              ],
            }
          : {})}
        tabs={[
          { id: 'general', label: 'General', hasError: marked.has('general') },
          { id: 'locations', label: 'Storage locations', locked: !plant },
        ]}
        lockedNote="Storage locations open once the plant is saved."
        panel={(id) =>
          id === 'general' ? (
            <FormSection title="General">
              {!plant && (
                <div>
                  <Combobox
                    label="Company"
                    name="companyId"
                    options={companies.map((c) => ({ value: c.id, label: c.name }))}
                    defaultValue={companyId ?? undefined}
                    placeholder="Type to search"
                    required
                  />
                  {errors.companyId && <p className="field__error">{errors.companyId}</p>}
                </div>
              )}
              <Field
                label="Code"
                name="code"
                defaultValue={plant?.code}
                error={errors.code}
                required
              />
              <Field
                label="Description"
                name="description"
                defaultValue={plant?.description}
                error={errors.description}
                required
              />
              <Field
                label="Address"
                name="address"
                defaultValue={plant?.address}
                error={errors.address}
              />
            </FormSection>
          ) : plant ? (
            <section className="form-section" aria-label="Storage locations">
              <div className="form-section__head">
                <h2>Storage locations</h2>
                <div className="form-section__aside">
                  <NewButton to={`${PLANTS_URL}/${plant.id}/locations/new`}>
                    Add storage location
                  </NewButton>
                </div>
              </div>
              <DataTable
                caption={`Storage locations of ${plant.code}`}
                columns={locationColumns}
                rows={plant.storageLocations}
                rowKey={(l) => l.id}
                rowHref={(l) => `${PLANTS_URL}/${plant.id}/locations/${l.id}`}
                empty="No storage locations yet."
              />
            </section>
          ) : null
        }
      />
    </Form>
  );
}

/** A storage location on its own full-width page (`plants/:plantId/locations/new` and `.../:locationId`). */
export function LocationForm({
  plant,
  location,
  errors = {},
}: {
  plant: Plant;
  location: StorageLocation | null;
  errors?: Errors;
}) {
  const listUrl = `${PLANTS_URL}/${plant.id}`;
  const title = location ? `Edit ${location.code}` : 'New storage location';
  return (
    <FormPage
      breadcrumb={[
        { label: 'Master data' },
        { label: 'Plants and storage locations', to: PLANTS_URL },
        { label: plant.code, to: listUrl },
        { label: title },
      ]}
      title={title}
      listUrl={listUrl}
      formId="location-form"
      saveLabel={location ? 'Save changes' : 'Create storage location'}
      sectionTitle={`Storage location of plant ${plant.code}`}
      hasErrors={Object.keys(errors).length > 0}
    >
      <input type="hidden" name="intent" value="location" />
      {location ? (
        <input type="hidden" name="id" value={location.id} />
      ) : (
        <input type="hidden" name="plantId" value={plant.id} />
      )}
      <Field label="Code" name="code" defaultValue={location?.code} error={errors.code} required />
      <Field
        label="Description"
        name="description"
        defaultValue={location?.description}
        error={errors.description}
        required
      />
    </FormPage>
  );
}
