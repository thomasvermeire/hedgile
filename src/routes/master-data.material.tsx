import {
  redirect,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import {
  MATERIALS_URL,
  MaterialRecord,
  materialBody,
  materialFields,
} from '../master-data/MaterialPages';
import type { MaterialDetail } from '../master-data/materials';
import type { RelatedContract } from '../master-data/related-contracts';
import type { CardResult } from '../ui/RecordCards';
import { api } from '../web/api';

export const handle = { title: 'Materials · Hedgile' };

/** `materials/new` has no `materialId`; `materials/:materialId` loads the material and its contracts. */
export async function loader({ params }: LoaderFunctionArgs) {
  if (!params.materialId) return { material: null, contracts: [] as RelatedContract[] };
  const id = encodeURIComponent(params.materialId);
  const [material, { contracts }] = await Promise.all([
    api.get<MaterialDetail>(`/materials/${id}`),
    api.get<{ contracts: RelatedContract[] }>(`/materials/${id}/contracts`),
  ]);
  return { material, contracts };
}

/**
 * Create (no id), or save one card (`intent=card`: only that card's fields are sent; the stored
 * material fills in the rest, so the update API still gets the whole record).
 */
export async function action({ request }: ActionFunctionArgs): Promise<CardResult | Response> {
  const form = await request.formData();
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === 'string') values[key] = value;
  const { id, intent, card, ...rest } = values;
  const fields = materialFields(rest);
  if (id && intent === 'card') {
    const current = await api.get<MaterialDetail>(`/materials/${encodeURIComponent(id)}`);
    const result = await api.put(`/materials/${encodeURIComponent(id)}`, {
      ...materialBody(current),
      ...fields,
    });
    if (!result.ok) return { errors: result.errors };
    return { saved: card ?? '' };
  }
  const body = { payableMetals: [], typicalAnalysis: [], ...fields };
  const result = id
    ? await api.put(`/materials/${encodeURIComponent(id)}`, body)
    : await api.post('/materials', body);
  if (!result.ok) return { errors: result.errors };
  return redirect(MATERIALS_URL);
}

export default function MaterialRecordPage() {
  const { material, contracts } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const errors: Partial<Record<string, string>> =
    (actionData && 'errors' in actionData ? actionData.errors : undefined) ?? {};
  return <MaterialRecord material={material} contracts={contracts} errors={errors} />;
}
