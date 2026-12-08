import { useActionData, useLoaderData } from 'react-router';
import { actionErrors, PartnersPage } from '../partners/PartnersPage';
import { partnersAction, partnersLoader } from '../partners/route';

export const handle = { title: 'Vendors · Hedgile' };

export const loader = partnersLoader('vendor');
export const action = partnersAction('vendor');

export default function Vendors() {
  const data = useLoaderData<typeof loader>();
  const errors = actionErrors(useActionData());
  return <PartnersPage role="vendor" {...data} errors={errors} />;
}
