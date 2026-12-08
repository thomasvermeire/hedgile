import { useLoaderData } from 'react-router';
import type { StockValuationMethod } from '../master-data/companies';
import { ValuationRunPage } from '../valuation/ValuationRunPage';
import type { ValuationRun } from '../valuation/runs';
import { api } from '../web/api';

export const handle = { title: 'Valuation Run · Hedgile' };

export async function loader() {
  const [{ runs }, { companies }] = await Promise.all([
    api.get<{ runs: ValuationRun[] }>('/valuation-runs'),
    api.get<{
      companies: Array<{
        id: string;
        name: string;
        stockValuationMethod: StockValuationMethod | null;
      }>;
    }>('/companies'),
  ]);
  return { runs, companies };
}

export default function ValuationRunRoute() {
  const { runs, companies } = useLoaderData<typeof loader>();
  return (
    <ValuationRunPage
      runs={runs}
      companies={companies}
      today={new Date().toISOString().slice(0, 10)}
    />
  );
}
