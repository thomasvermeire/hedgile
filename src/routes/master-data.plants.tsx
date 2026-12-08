import {
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import type { Company } from '../master-data/companies';
import type { Plant } from '../master-data/plants';
import { CardList } from '../ui/CardList';
import { Combobox } from '../ui/Combobox';
import { Field } from '../ui/Field';
import { api } from '../web/api';

export const handle = { title: 'Plants · Hedgile' };

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const [{ plants }, { companies }] = await Promise.all([
    api.get<{ plants: Plant[] }>('/plants'),
    api.get<{ companies: Company[] }>('/companies'),
  ]);
  const editPlant = url.searchParams.get('edit');
  const newLocation = url.searchParams.get('newLocation');
  const editLocation = url.searchParams.get('editLocation');
  const location = editLocation
    ? (plants.flatMap((p) => p.storageLocations).find((l) => l.id === editLocation) ?? null)
    : null;
  return {
    plants,
    companies,
    editing: plants.find((p) => p.id === editPlant) ?? null,
    creating: url.searchParams.has('new'),
    locationPlantId: newLocation ?? location?.plantId ?? null,
    location,
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === 'string') values[key] = value;
  const { intent, id, plantId, ...body } = values;
  let result;
  if (intent === 'location') {
    result = id
      ? await api.put(`/plants/storage-locations/${encodeURIComponent(id)}`, body)
      : await api.post(`/plants/${encodeURIComponent(plantId ?? '')}/storage-locations`, body);
  } else {
    result = id
      ? await api.put(`/plants/${encodeURIComponent(id)}`, body)
      : await api.post('/plants', body);
  }
  if (!result.ok) return { errors: result.errors };
  return redirect('/master-data/plants');
}

export default function Plants() {
  const { plants, companies, editing, creating, locationPlantId, location } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const errors: Partial<Record<string, string>> =
    (actionData && 'errors' in actionData ? actionData.errors : undefined) ?? {};
  const busy = useNavigation().state === 'submitting';
  const companyName = (id: string) => companies.find((c) => c.id === id)?.name ?? id;
  const showForm = creating || editing || locationPlantId;
  const actions = (
    <div className="form-actions">
      <button type="submit" className="button button--primary" disabled={busy}>
        Save
      </button>
      <Link to="/master-data/plants" className="button">
        Cancel
      </Link>
    </div>
  );

  return (
    <>
      <p className="breadcrumb">Master Data</p>
      <h1>Plants and storage locations</h1>
      <div className={showForm ? 'split' : undefined}>
        <CardList
          title="Plants"
          createTo="?new"
          createLabel="Create plant"
          emptyText="No plants yet. Use the plus to add one."
          items={plants.map((p) => ({
            id: p.id,
            title: `${p.code} · ${p.description}`,
            subtitle: `${companyName(p.companyId)} · plant ${p.internalNumber}`,
            editTo: `?edit=${p.id}`,
            details: (
              <>
                {p.address && <p>{p.address}</p>}
                <ul aria-label={`Storage locations of ${p.code}`}>
                  {p.storageLocations.map((l) => (
                    <li key={l.id}>
                      {l.code} · {l.description} <Link to={`?editLocation=${l.id}`}>Edit</Link>
                    </li>
                  ))}
                </ul>
                <Link to={`?newLocation=${p.id}`}>Add storage location</Link>
              </>
            ),
          }))}
        />
        {locationPlantId ? (
          <Form method="post" className="panel-form" key={location?.id ?? `loc-${locationPlantId}`}>
            <h2>{location ? `Edit ${location.code}` : 'New storage location'}</h2>
            <input type="hidden" name="intent" value="location" />
            {location ? (
              <input type="hidden" name="id" value={location.id} />
            ) : (
              <input type="hidden" name="plantId" value={locationPlantId} />
            )}
            <Field
              label="Code"
              name="code"
              defaultValue={location?.code}
              error={errors.code}
              required
            />
            <Field
              label="Description"
              name="description"
              defaultValue={location?.description}
              error={errors.description}
              required
            />
            {actions}
          </Form>
        ) : (
          showForm && (
            <Form method="post" className="panel-form" key={editing?.id ?? 'new'}>
              <h2>{editing ? `Edit ${editing.code}` : 'New plant'}</h2>
              {editing ? (
                <input type="hidden" name="id" value={editing.id} />
              ) : (
                <>
                  <Combobox
                    label="Company"
                    name="companyId"
                    options={companies.map((c) => ({ value: c.id, label: c.name }))}
                    placeholder="Type to search"
                    required
                  />
                  {errors.companyId && <p className="field__error">{errors.companyId}</p>}
                </>
              )}
              <Field
                label="Code"
                name="code"
                defaultValue={editing?.code}
                error={errors.code}
                required
              />
              <Field
                label="Description"
                name="description"
                defaultValue={editing?.description}
                error={errors.description}
                required
              />
              <Field
                label="Address"
                name="address"
                defaultValue={editing?.address}
                error={errors.address}
              />
              {actions}
            </Form>
          )
        )}
      </div>
    </>
  );
}
