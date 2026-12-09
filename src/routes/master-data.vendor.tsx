import { useActionData, useLoaderData } from 'react-router';
import { actionErrors, PartnerRecord } from '../partners/PartnerPages';
import { partnerRecordLoader, partnersAction } from '../partners/route';

export const handle = { title: 'Vendors · Hedgile' };

export const loader = partnerRecordLoader('vendor');
export const action = partnersAction('vendor');

/** `vendors/new` and `vendors/:partnerId`: one vendor on a full-width record page. */
export default function VendorRecord() {
  const { partner, contracts } = useLoaderData<typeof loader>();
  const errors = actionErrors(useActionData());
  return (
    <PartnerRecord role="vendor" partner={partner} contracts={contracts} errors={errors ?? {}} />
  );
}
