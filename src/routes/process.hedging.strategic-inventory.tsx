import { useLoaderData } from 'react-router';
import { StrategicInventoryPage } from '../strategic/StrategicInventoryPage';
import type { StrategicBuild } from '../strategic/strategic';
import { api } from '../web/api';

export const handle = { title: 'Strategic Inventory · Hedgile' };

export async function loader() {
  const [{ builds }, { companies }, { metals }, session] = await Promise.all([
    api.get<{ builds: StrategicBuild[] }>('/strategic-inventory/builds'),
    api.get<{ companies: Array<{ id: string; name: string }> }>('/companies'),
    api.get<{ metals: Array<{ name: string }> }>('/markets'),
    api.get<{ testMode: boolean }>('/session'),
  ]);
  return {
    builds,
    companies,
    metals: metals.map((m) => m.name),
    testMode: session.testMode,
  };
}

export default function StrategicInventoryRoute() {
  const data = useLoaderData<typeof loader>();
  return <StrategicInventoryPage {...data} />;
}
