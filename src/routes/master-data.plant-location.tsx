import {
  data,
  redirect,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import { PLANTS_URL } from '../master-data/CompanyPages';
import { LocationForm } from '../master-data/PlantPages';
import type { Plant } from '../master-data/plants';
import { api } from '../web/api';

export const handle = { title: 'Plants · Hedgile' };

/** `plants/:plantId/locations/new` and `plants/:plantId/locations/:locationId`. */
export async function loader({ params }: LoaderFunctionArgs) {
  const plant = await api.get<Plant>(`/plants/${encodeURIComponent(params.plantId ?? '')}`);
  const location = params.locationId
    ? (plant.storageLocations.find((l) => l.id === params.locationId) ?? null)
    : null;
  if (params.locationId && !location) throw data('Not found', { status: 404 });
  return { plant, location };
}

export async function action({ request, params }: ActionFunctionArgs) {
  const form = await request.formData();
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === 'string') values[key] = value;
  const { id, plantId, code, description } = values;
  const body = { code, description };
  const result = id
    ? await api.put(`/plants/storage-locations/${encodeURIComponent(id)}`, body)
    : await api.post(
        `/plants/${encodeURIComponent(plantId ?? params.plantId ?? '')}/storage-locations`,
        body
      );
  if (!result.ok) return { errors: result.errors };
  return redirect(`${PLANTS_URL}/${params.plantId ?? plantId ?? ''}`);
}

export default function PlantLocationPage() {
  const { plant, location } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const errors: Partial<Record<string, string>> =
    (actionData && 'errors' in actionData ? actionData.errors : undefined) ?? {};
  return <LocationForm plant={plant} location={location} errors={errors} />;
}
