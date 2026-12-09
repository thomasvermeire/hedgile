import { useLoaderData } from 'react-router';
import { CompaniesList, type CompanyRow } from '../master-data/CompanyPages';
import { api } from '../web/api';

export const handle = { title: 'Companies · Hedgile' };

export async function loader() {
  const { companies } = await api.get<{ companies: CompanyRow[] }>('/companies');
  return { companies };
}

export default function Companies() {
  const { companies } = useLoaderData<typeof loader>();
  return <CompaniesList companies={companies} />;
}
