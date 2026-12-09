import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { DataTable, type Column } from '../ui/DataTable';
import { NewButton } from '../ui/ListPage';
import { PageHeader } from '../ui/PageHeader';
import {
  CardField,
  CardSelect,
  CardStack,
  CreateForm,
  InfoCard,
  RecordHeader,
  RecordMenu,
  RecordPageShell,
} from '../ui/RecordCards';
import { tabsWithErrors } from '../ui/RecordPage';
import { COMPANIES_URL, PLANTS_URL } from './CompanyPages';
import type { Company } from './companies';
import type { Plant, StorageLocation } from './plants';

type Errors = Partial<Record<string, string>>;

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

/** The fields of the plant's General card, so an error on one of them opens the card. */
export const plantCardFields = {
  general: ['companyId', 'code', 'description', 'address'],
} as const;

/** The card id of a storage location's card (`location:new` for the one being added). */
export const locationCard = (id: string) => `location:${id}`;

/** Where the plant's company lists its plants: the company page on its Plants menu. */
export function companyPlantsUrl(companyId: string): string {
  return `${COMPANIES_URL}/${companyId}?tab=plants`;
}

function plantEdit(
  plant: Plant | null,
  companies: Company[],
  companyId: string | null,
  errors: Errors
) {
  return (
    <>
      {!plant && (
        <CardSelect
          label="Company"
          name="companyId"
          defaultValue={companyId}
          options={companies.map((c) => ({ value: c.id, label: c.name }))}
          blank="Choose a company"
          error={errors.companyId}
        />
      )}
      <CardField
        label="Code"
        name="code"
        defaultValue={plant?.code}
        placeholder="e.g. HK01"
        error={errors.code}
      />
      <CardField
        label="Description"
        name="description"
        defaultValue={plant?.description}
        placeholder="e.g. Hong Kong trading plant"
        error={errors.description}
      />
      <CardField
        label="Address"
        name="address"
        defaultValue={plant?.address}
        placeholder="Optional"
        error={errors.address}
      />
    </>
  );
}

function locationEdit(location: StorageLocation | null, errors: Errors) {
  return (
    <>
      <CardField
        label="Code"
        name="code"
        defaultValue={location?.code}
        placeholder="e.g. A1"
        error={errors.code}
      />
      <CardField
        label="Description"
        name="description"
        defaultValue={location?.description}
        placeholder="e.g. Warehouse A"
        error={errors.description}
      />
    </>
  );
}

/**
 * One plant on a full-width record page, laid out like the other master data records: the menu
 * General / Storage locations. General is one card (Edit opens it as a form); Storage locations
 * stacks one card per location, each edited in place, and + Add storage location opens a new card.
 * A new plant is one create form; its storage locations come once it is saved.
 */
export function PlantRecord({
  plant,
  companies,
  companyId = null,
  errors = {},
}: {
  plant: Plant | null;
  companies: Company[];
  /** The company a new plant starts with (`?companyId=` from the company page). */
  companyId?: string | null;
  errors?: Errors;
}) {
  const [params] = useSearchParams();
  const [menu, setMenu] = useState<'general' | 'related'>(
    params.get('tab') === 'locations' ? 'related' : 'general'
  );
  const [editing, setEditing] = useState<string | null>(
    tabsWithErrors(errors, plantCardFields).size > 0 ? 'general' : null
  );
  const company = companies.find((c) => c.id === (plant?.companyId ?? companyId));
  const back = company ? companyPlantsUrl(company.id) : COMPANIES_URL;
  const section = company?.name ?? 'Companies';

  if (!plant) {
    return (
      <RecordPageShell>
        <RecordHeader section={section} sectionUrl={back} title="New plant" />
        <CreateForm
          formId="plant-form"
          createLabel="Create plant"
          cancelTo={back}
          hasErrors={Object.keys(errors).length > 0}
        >
          <InfoCard
            cardId="general"
            title="General"
            values={[]}
            editing
            create
            onEdit={() => undefined}
            onClose={() => undefined}
            errors={errors}
            edit={(shown) => plantEdit(null, companies, companyId, shown)}
          />
        </CreateForm>
      </RecordPageShell>
    );
  }

  return (
    <RecordPageShell>
      <RecordHeader
        section={section}
        sectionUrl={back}
        title={plant.description}
        code={plant.code}
      />
      <RecordMenu
        label="Plant"
        related="Storage locations"
        active={menu}
        onChange={(id) => {
          setMenu(id);
          setEditing(null);
        }}
      />
      {menu === 'general' ? (
        <CardStack>
          <InfoCard
            cardId="general"
            title="General"
            recordId={plant.id}
            values={[
              { label: 'Company', value: company?.name ?? plant.companyId },
              { label: 'Code', value: plant.code },
              { label: 'Plant number', value: String(plant.internalNumber) },
              { label: 'Address', value: plant.address },
            ]}
            editing={editing === 'general'}
            onEdit={() => setEditing('general')}
            onClose={() => setEditing(null)}
            errors={editing === 'general' ? errors : {}}
            edit={(shown) => plantEdit(plant, companies, null, shown)}
          />
        </CardStack>
      ) : (
        <CardStack>
          <div className="mdr-toolbar">
            <button
              type="button"
              className="mdr-button"
              onClick={() => setEditing(locationCard('new'))}
              disabled={editing === locationCard('new')}
            >
              + Add storage location
            </button>
          </div>
          {editing === locationCard('new') && (
            <InfoCard
              cardId={locationCard('new')}
              title="New storage location"
              recordId={plant.id}
              values={[]}
              editing
              onEdit={() => undefined}
              onClose={() => setEditing(null)}
              edit={(shown) => locationEdit(null, shown)}
            />
          )}
          {plant.storageLocations.length === 0 && editing !== locationCard('new') && (
            <p className="muted">No storage locations yet for this plant.</p>
          )}
          {plant.storageLocations.map((l) => (
            <InfoCard
              key={l.id}
              cardId={locationCard(l.id)}
              title={l.description}
              recordId={plant.id}
              values={[
                { label: 'Code', value: l.code },
                { label: 'Description', value: l.description },
              ]}
              editing={editing === locationCard(l.id)}
              onEdit={() => setEditing(locationCard(l.id))}
              onClose={() => setEditing(null)}
              edit={(shown) => locationEdit(l, shown)}
            />
          ))}
        </CardStack>
      )}
    </RecordPageShell>
  );
}
