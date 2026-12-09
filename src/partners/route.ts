import { data, redirect, type ActionFunctionArgs, type LoaderFunctionArgs } from 'react-router';
import type { RelatedContract } from '../master-data/related-contracts';
import type { CardResult } from '../ui/RecordCards';
import { api } from '../web/api';
import { partnerFormValues } from './PartnerPages';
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

/** Client loader of a record page (`<list>/new` has no `partnerId`, `<list>/:partnerId` the partner and its contracts). */
export function partnerRecordLoader(role: PartnerRole) {
  return async function loader({ params }: LoaderFunctionArgs) {
    if (!params.partnerId) return { partner: null, contracts: [] as RelatedContract[] };
    const id = encodeURIComponent(params.partnerId);
    const [partner, { contracts }] = await Promise.all([
      api.get<Partner>(`/partners/${id}`),
      api.get<{ contracts: RelatedContract[] }>(`/partners/${id}/contracts`),
    ]);
    // The page of a vendor never opens a customer (and the other way round).
    if (partner.role !== role) throw data('Not found', { status: 404 });
    return { partner, contracts };
  };
}

/**
 * Client action of a record page: create, or save one card (`intent=card`: only that card's fields
 * are sent, the stored partner fills in the rest for the update API).
 */
export function partnersAction(role: PartnerRole) {
  return async function action({ request }: ActionFunctionArgs): Promise<CardResult | Response> {
    const form = await request.formData();
    const values: Record<string, string> = {};
    for (const [key, value] of form.entries()) if (typeof value === 'string') values[key] = value;
    const { id, intent, card, ...body } = values;
    if (id && intent === 'card') {
      const current = await api.get<Partner>(`/partners/${encodeURIComponent(id)}`);
      const result = await api.put(`/partners/${encodeURIComponent(id)}`, {
        ...partnerFormValues(current),
        ...body,
      });
      if (!result.ok) return { errors: result.errors };
      return { saved: card ?? '' };
    }
    const result = id
      ? await api.put(`/partners/${encodeURIComponent(id)}`, body)
      : await api.post('/partners', { ...body, role });
    if (!result.ok) return { errors: result.errors };
    return redirect(base(role));
  };
}
