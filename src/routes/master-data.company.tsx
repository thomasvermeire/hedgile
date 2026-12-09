import {
  redirect,
  useActionData,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import type { Company } from '../master-data/companies';
import { COMPANIES_URL, CompanyRecord } from '../master-data/CompanyPages';
import type { Plant } from '../master-data/plants';
import { api } from '../web/api';

export const handle = { title: 'Companies · Hedgile' };

/** `companies/new` has no `companyId`; `companies/:companyId` loads the company, its files and plants. */
export async function loader({ params }: LoaderFunctionArgs) {
  const id = params.companyId;
  if (!id) return { company: null, attachments: [], plants: [] };
  const [company, { attachments }, { plants }] = await Promise.all([
    api.get<Company>(`/companies/${encodeURIComponent(id)}`),
    api.get<{ attachments: { id: string; objectId: string; filename: string }[] }>('/companies'),
    api.get<{ plants: Plant[] }>(`/plants?companyId=${encodeURIComponent(id)}`),
  ]);
  return { company, attachments: attachments.filter((a) => a.objectId === id), plants };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const values: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === 'string') values[key] = value;
  const { id, ...body } = values;
  const result = id
    ? await api.put(`/companies/${encodeURIComponent(id)}`, body)
    : await api.post('/companies', body);
  if (!result.ok) return { errors: result.errors };
  return redirect(COMPANIES_URL);
}

export default function CompanyRecordPage() {
  const { company, attachments, plants } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const errors: Partial<Record<string, string>> =
    (actionData && 'errors' in actionData ? actionData.errors : undefined) ?? {};
  return (
    <CompanyRecord company={company} attachments={attachments} plants={plants} errors={errors} />
  );
}
