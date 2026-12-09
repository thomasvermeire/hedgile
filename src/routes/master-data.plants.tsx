import { useLoaderData } from 'react-router';
import type { Company } from '../master-data/companies';
import { PlantsList } from '../master-data/PlantPages';
import type { Plant } from '../master-data/plants';
import { api } from '../web/api';

export const handle = { title: 'Plants · Hedgile' };

export async function loader() {
  const [{ plants }, { companies }] = await Promise.all([
    api.get<{ plants: Plant[] }>('/plants'),
    api.get<{ companies: Company[] }>('/companies'),
  ]);
  return { plants, companies };
}

export default function Plants() {
  const { plants, companies } = useLoaderData<typeof loader>();
  return <PlantsList plants={plants} companies={companies} />;
}
