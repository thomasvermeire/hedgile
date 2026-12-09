import { data, redirect, type ActionFunctionArgs, type LoaderFunctionArgs } from 'react-router';
import { api } from '../web/api';
import type { Partner, PartnerRole } from './partners';
import { partnerRoleLabels } from './partners';

function base(role: PartnerRole): string {
  return `/master-data/${partnerRoleLabels[role].plural.toLowerCase()}`;
}

/** Client loader of a vendors or customers list: all partners of the role. */
export function partnersLoader(role: PartnerRole) {
  return async function loader() {
    const { partners } = await api.get<{ partners: Partner[] }>(`/partners?role=${role}`);
    return { partners };
  };
}

/** Client loader of a record page (`<list>/new` has no `partnerId`, `<list>/:partnerId` the partner). */
export function partnerRecordLoader(role: PartnerRole) {
  return async function loader({ params }: LoaderFunctionArgs) {
    if (!params.partnerId) return { partner: null };
    const partner = await api.get<Partner>(`/partners/${encodeURIComponent(params.partnerId)}`);
    // The page of a vendor never opens a customer (and the other way round).
    if (partner.role !== role) throw data('Not found', { status: 404 });
    return { partner };
  };
}

/** Client action of a record page: create, or update when the form has an id. */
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
    return redirect(base(role));
  };
}
