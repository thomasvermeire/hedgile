import { data, useActionData, useLoaderData, type ActionFunctionArgs } from 'react-router';
import { ParametersPage, type ParameterView } from '../parameters/ParametersPage';
import { api } from '../web/api';

export const handle = { title: 'Parameters · Settings · Hedgile' };

export async function loader() {
  return api.get<{ parameters: ParameterView[]; isAdmin: boolean }>('/parameters');
}

/** One request for all edited values: the server validates and writes them together, or none. */
export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const raw = form.get('changes');
  let values: unknown;
  try {
    values = JSON.parse(typeof raw === 'string' ? raw : '');
  } catch {
    throw data('Unknown changes', { status: 400 });
  }
  const result = await api.put('/parameters', { values });
  if (!result.ok) return { errors: result.errors };
  return { errors: {} };
}

export default function Parameters() {
  const { parameters, isAdmin } = useLoaderData<typeof loader>();
  const actionData = useActionData<{ errors: Record<string, string> }>();
  // A fresh page state after a save (the loader's values changed); a refused save keeps the edits.
  const saved = parameters.map((p) => `${p.key}=${p.value}:${p.history.length}`).join('|');
  return (
    <ParametersPage
      key={saved}
      parameters={parameters}
      isAdmin={isAdmin}
      errors={actionData?.errors ?? {}}
    />
  );
}
