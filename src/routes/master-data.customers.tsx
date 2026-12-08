import { useActionData, useLoaderData } from 'react-router';
import { actionErrors, PartnersPage } from '../partners/PartnersPage';
import { partnersAction, partnersLoader } from '../partners/route';

export const handle = { title: 'Customers · Hedgile' };

export const loader = partnersLoader('customer');
export const action = partnersAction('customer');

export default function Customers() {
  const data = useLoaderData<typeof loader>();
  const errors = actionErrors(useActionData());
  return <PartnersPage role="customer" {...data} errors={errors} />;
}
