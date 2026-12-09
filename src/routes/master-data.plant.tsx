import {
  redirect,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import type { Company } from '../master-data/companies';
import { companyPlantsUrl, PlantRecord } from '../master-data/PlantPages';
import type { Plant } from '../master-data/plants';
import type { CardResult } from '../ui/RecordCards';
import { api } from '../web/api';

export const handle = { title: 'Plants · Hedgile' };

/** `plants/new` has no `plantId` (and may carry `?companyId=`); `plants/:plantId` loads the plant. */
export async function loader({ params, request }: LoaderFunctionArgs) {
  const [plant, { companies }] = await Promise.all([
    params.plantId ? api.get<Plant>(`/plants/${encodeURIComponent(params.plantId)}`) : null,
    api.get<{ companies: Company[] }>('/companies'),
  ]);
  return { plant, companies, companyId: new URL(request.url).searchParams.get('companyId') };
}

/**
 * Create a plant (no id), or save one card (`intent=card`): `general` saves the plant,
 * `location:new` adds a storage location and `location:<id>` saves that one.
 */
export async function action({
  request,
  params,
}: ActionFunctionArgs): Promise<CardResult | Response> {
  const form = await request.formData();
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === 'string') values[key] = value;
  const { id, intent, card = '', ...fields } = values;
  if (intent === 'card' && card.startsWith('location:')) {
    const locationId = card.slice('location:'.length);
    const plantId = id ?? params.plantId ?? '';
    const body = { code: fields.code, description: fields.description };
    const result =
      locationId === 'new'
        ? await api.post(`/plants/${encodeURIComponent(plantId)}/storage-locations`, body)
        : await api.put(`/plants/storage-locations/${encodeURIComponent(locationId)}`, body);
    return result.ok ? { saved: card } : { errors: result.errors };
  }
  if (intent === 'card' && id) {
    const result = await api.put(`/plants/${encodeURIComponent(id)}`, {
      code: fields.code,
      description: fields.description,
      address: fields.address,
    });
    return result.ok ? { saved: card } : { errors: result.errors };
  }
  const result = await api.post<{ id: string }>('/plants', fields);
  if (!result.ok) return { errors: result.errors };
  return redirect(
    fields.companyId ? companyPlantsUrl(fields.companyId) : `/master-data/plants/${result.data.id}`
  );
}

export default function PlantRecordPage() {
  const { plant, companies, companyId } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const errors: Partial<Record<string, string>> =
    (actionData && 'errors' in actionData ? actionData.errors : undefined) ?? {};
  return <PlantRecord plant={plant} companies={companies} companyId={companyId} errors={errors} />;
}
