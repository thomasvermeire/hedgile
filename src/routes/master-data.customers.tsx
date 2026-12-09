import { useLoaderData } from 'react-router';
import { PartnersList } from '../partners/PartnerPages';
import { partnersLoader } from '../partners/route';

export const handle = { title: 'Customers · Hedgile' };

export const loader = partnersLoader('customer');

export default function Customers() {
  const { partners } = useLoaderData<typeof loader>();
  return <PartnersList role="customer" partners={partners} />;
}
