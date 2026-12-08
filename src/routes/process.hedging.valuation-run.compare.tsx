import { useLoaderData, type LoaderFunctionArgs } from 'react-router';
import type { RunComparison } from '../valuation/compare';
import { RunComparisonPage } from '../valuation/RunComparisonPage';
import type { ValuationRun } from '../valuation/runs';
import { api } from '../web/api';

export const handle = { title: 'Compare runs · Hedgile' };

export async function loader({ request }: LoaderFunctionArgs) {
  const { runs } = await api.get<{ runs: ValuationRun[] }>('/valuation-runs');
  const params = new URL(request.url).searchParams;
  const fromId = params.get('from') || null;
  const toId = params.get('to') || null;
  const comparison =
    fromId && toId
      ? await api.get<RunComparison>(
          `/valuation-runs/compare?from=${encodeURIComponent(fromId)}&to=${encodeURIComponent(toId)}`
        )
      : null;
  return { runs: runs.filter((r) => r.status === 'done'), comparison, fromId, toId };
}

export default function CompareRunsRoute() {
  const { runs, comparison, fromId, toId } = useLoaderData<typeof loader>();
  return <RunComparisonPage runs={runs} comparison={comparison} fromId={fromId} toId={toId} />;
}
