import { useLoaderData, type LoaderFunctionArgs } from 'react-router';
import { PriceChart } from '../prices/PriceChart';
import { PriceSourceInfo } from '../prices/PriceSourceInfo';
import { PriceTable } from '../prices/PriceTable';
import type { PricePage } from '../prices/types';
import { api } from '../web/api';

export async function loader({ params }: LoaderFunctionArgs) {
  return api.get<PricePage>(
    `/market-data/metals/${encodeURIComponent(params.referenceId ?? '')}/prices`
  );
}

export const handle = { title: 'Metal · Market Data · Hedgile' };

export default function MetalReference() {
  const page = useLoaderData<typeof loader>();
  const { reference } = page;
  return (
    <>
      <p className="breadcrumb">Market Data / Metals</p>
      <div className="price-page__head">
        <div>
          <h1>{reference.name}</h1>
          <p className="muted">
            {reference.metal} · publisher {reference.source} · prices in {page.unitLabel}
          </p>
        </div>
        <PriceSourceInfo source={page.source} />
      </div>
      <PriceChart
        points={page.prices.map((p) => ({ date: p.date, value: p.value }))}
        unitLabel={page.unitLabel}
      />
      <PriceTable prices={page.prices} unitLabel={page.unitLabel} />
    </>
  );
}
