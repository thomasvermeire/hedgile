import { useLoaderData, type LoaderFunctionArgs } from 'react-router';
import { MetalReportPage } from '../valuation/MetalReportPage';
import type { ContractValue } from '../valuation/penalties';
import type { MetalReport } from '../valuation/report';
import type { ValuationRun } from '../valuation/runs';
import { api } from '../web/api';

export const handle = { title: 'Metal Report · Hedgile' };

export async function loader({ request }: LoaderFunctionArgs) {
  const { runs } = await api.get<{ runs: ValuationRun[] }>('/valuation-runs');
  const done = runs.filter((r) => r.status === 'done');
  const wanted = new URL(request.url).searchParams.get('run');
  const run = done.find((r) => r.id === wanted) ?? done[0];
  if (!run) return { runs: done, selected: null };
  const body = await api.get<{
    run: ValuationRun;
    reports: MetalReport[];
    contractValues?: ContractValue[];
  }>(`/valuation-runs/${encodeURIComponent(run.id)}/report`);
  return { runs: done, selected: body };
}

export default function MetalReportRoute() {
  const { runs, selected } = useLoaderData<typeof loader>();
  return <MetalReportPage runs={runs} selected={selected} />;
}
