import {
  redirect,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import type { Company } from '../master-data/companies';
import { PLANTS_URL } from '../master-data/CompanyPages';
import { PlantRecord } from '../master-data/PlantPages';
import type { Plant } from '../master-data/plants';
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

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === 'string') values[key] = value;
  const { id, ...body } = values;
  const result = id
    ? await api.put(`/plants/${encodeURIComponent(id)}`, body)
    : await api.post('/plants', body);
  if (!result.ok) return { errors: result.errors };
  return redirect(PLANTS_URL);
}

export default function PlantRecordPage() {
  const { plant, companies, companyId } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const errors: Partial<Record<string, string>> =
    (actionData && 'errors' in actionData ? actionData.errors : undefined) ?? {};
  return <PlantRecord plant={plant} companies={companies} companyId={companyId} errors={errors} />;
}
