import {
  redirect,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import { MATERIALS_URL, MaterialRecord } from '../master-data/MaterialPages';
import type { MaterialDetail } from '../master-data/materials';
import { api } from '../web/api';

export const handle = { title: 'Materials · Hedgile' };

/** `materials/new` has no `materialId`; `materials/:materialId` loads the material. */
export async function loader({ params }: LoaderFunctionArgs) {
  const material = params.materialId
    ? await api.get<MaterialDetail>(`/materials/${encodeURIComponent(params.materialId)}`)
    : null;
  return { material };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === 'string') values[key] = value;
  const { id, payableMetals, typicalAnalysis, ...rest } = values;
  const body = {
    ...rest,
    payableMetals: (payableMetals ?? '')
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((symbol) => symbol.charAt(0).toUpperCase() + symbol.slice(1).toLowerCase()),
    typicalAnalysis: parseLines(typicalAnalysis),
  };
  const result = id
    ? await api.put(`/materials/${encodeURIComponent(id)}`, body)
    : await api.post('/materials', body);
  if (!result.ok) return { errors: result.errors };
  return redirect(MATERIALS_URL);
}

function parseLines(json: string | undefined): unknown[] {
  try {
    const parsed: unknown = JSON.parse(json ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function MaterialRecordPage() {
  const { material } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const errors: Partial<Record<string, string>> =
    (actionData && 'errors' in actionData ? actionData.errors : undefined) ?? {};
  return <MaterialRecord material={material} errors={errors} />;
}
