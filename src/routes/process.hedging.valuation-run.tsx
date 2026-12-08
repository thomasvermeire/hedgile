import { useLoaderData, type LoaderFunctionArgs } from 'react-router';
import type { StockValuationMethod } from '../master-data/companies';
import { ValuationRunPage } from '../valuation/ValuationRunPage';
import type { ValuationRun } from '../valuation/runs';
import { api } from '../web/api';

export const handle = { title: 'Valuation Run · Hedgile' };

export async function loader({ request }: LoaderFunctionArgs) {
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
  /** `?runDate=` (from the offer after a price was saved) fills in the run date. */
  const runDate = new URL(request.url).searchParams.get('runDate');
  return {
    runs,
    companies,
    runDate: runDate && /^\d{4}-\d{2}-\d{2}$/.test(runDate) ? runDate : null,
  };
}

export default function ValuationRunRoute() {
  const { runs, companies, runDate } = useLoaderData<typeof loader>();
  return (
    <ValuationRunPage
      runs={runs}
      companies={companies}
      today={runDate ?? new Date().toISOString().slice(0, 10)}
    />
  );
}
