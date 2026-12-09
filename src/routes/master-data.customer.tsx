import { useActionData, useLoaderData } from 'react-router';
import { actionErrors, PartnerRecord } from '../partners/PartnerPages';
import { partnerRecordLoader, partnersAction } from '../partners/route';

export const handle = { title: 'Customers · Hedgile' };

export const loader = partnerRecordLoader('customer');
export const action = partnersAction('customer');

/** `customers/new` and `customers/:partnerId`: one customer on a full-width record page. */
export default function CustomerRecord() {
  const { partner, contracts } = useLoaderData<typeof loader>();
  const errors = actionErrors(useActionData());
  return (
    <PartnerRecord role="customer" partner={partner} contracts={contracts} errors={errors ?? {}} />
  );
}
