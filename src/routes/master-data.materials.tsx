import { useLoaderData } from 'react-router';
import { MaterialsList } from '../master-data/MaterialPages';
import type { MaterialRow } from '../master-data/materials';
import { api } from '../web/api';

export const handle = { title: 'Materials · Hedgile' };

export async function loader() {
  const { materials } = await api.get<{ materials: MaterialRow[] }>('/materials');
  return { materials };
}

export default function Materials() {
  const { materials } = useLoaderData<typeof loader>();
  return <MaterialsList materials={materials} />;
}
