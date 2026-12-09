import { useLoaderData } from 'react-router';
import { PartnersList } from '../partners/PartnerPages';
import { partnersLoader } from '../partners/route';

export const handle = { title: 'Vendors · Hedgile' };

export const loader = partnersLoader('vendor');

export default function Vendors() {
  const { partners } = useLoaderData<typeof loader>();
  return <PartnersList role="vendor" partners={partners} />;
}
