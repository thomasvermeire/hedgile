import { redirect, type ActionFunctionArgs, type LoaderFunctionArgs } from 'react-router';
import { api } from '../web/api';
import { partnerRoleLabels, type Partner, type PartnerRole } from './partners';

/** Client loader of a vendors or customers page: the list, and the partner being edited. */
export function partnersLoader(role: PartnerRole) {
  return async function loader({ request }: LoaderFunctionArgs) {
    const url = new URL(request.url);
    const editId = url.searchParams.get('edit');
    const [{ partners }, editing] = await Promise.all([
      api.get<{ partners: Partner[] }>(`/partners?role=${role}`),
      editId ? api.get<Partner>(`/partners/${encodeURIComponent(editId)}`) : null,
    ]);
    return { partners, editing, creating: url.searchParams.has('new') };
  };
}

/** Client action of a vendors or customers page: create, or update when the form has an id. */
export function partnersAction(role: PartnerRole) {
  return async function action({ request }: ActionFunctionArgs) {
    const form = await request.formData();
    const values: Record<string, string> = {};
    for (const [key, value] of form.entries()) if (typeof value === 'string') values[key] = value;
    const { id, ...body } = values;
    const result = id
      ? await api.put(`/partners/${encodeURIComponent(id)}`, body)
      : await api.post('/partners', { ...body, role });
    if (!result.ok) return { errors: result.errors };
    return redirect(`/master-data/${partnerRoleLabels[role].plural.toLowerCase()}`);
  };
}
