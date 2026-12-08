import { useLoaderData, type LoaderFunctionArgs } from 'react-router';
import { HedgingPage } from '../hedging/HedgingPage';
import { PRICE_STATUSES, type HedgingFilter, type HedgingOverview } from '../hedging/views';
import { api } from '../web/api';

export const handle = { title: 'Hedging lines · Hedgile' };

const QUERY_NAMES = ['metal', 'qp', 'contract', 'pricingLine', 'status', 'backtrading'] as const;

/** The page's filter from its address (see src/hedging/views.ts for the URL scheme). */
function filterOf(url: URL): HedgingFilter {
  const get = (name: string) => url.searchParams.get(name) || undefined;
  const status = PRICE_STATUSES.find((s) => s === get('status'));
  const backtrading = get('backtrading');
  const metal = get('metal');
  const qp = get('qp');
  const contractId = get('contract');
  const pricingLineId = get('pricingLine');
  return {
    ...(metal ? { metal } : {}),
    ...(qp ? { qp } : {}),
    ...(contractId ? { contractId } : {}),
    ...(pricingLineId ? { pricingLineId } : {}),
    ...(status ? { status } : {}),
    ...(backtrading ? { backtrading: backtrading === 'yes' } : {}),
  };
}

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const query = new URLSearchParams();
  for (const name of QUERY_NAMES) {
    const value = url.searchParams.get(name);
    if (value) query.set(name, value);
  }
  const overview = await api.get<HedgingOverview>(`/hedging/lines?${query.toString()}`);
  return { overview, filter: filterOf(url) };
}

export default function Hedging() {
  const { overview, filter } = useLoaderData<typeof loader>();
  return <HedgingPage overview={overview} filter={filter} />;
}
