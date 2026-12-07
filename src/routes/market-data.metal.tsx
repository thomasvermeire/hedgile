import { useLoaderData, type LoaderFunctionArgs } from 'react-router';
import { KnownBadge } from '../ui/KnownBadge';
import { api } from '../web/api';

interface MetalReference {
  id: string;
  metal: string;
  name: string;
  source: string;
}

export async function loader({ params }: LoaderFunctionArgs) {
  const { reference } = await api.get<{ reference: MetalReference }>(
    `/market-data/metals/${encodeURIComponent(params.referenceId ?? '')}`
  );
  return { reference };
}

export const handle = { title: 'Metal · Market Data · Hedgile' };

export default function MetalReference() {
  const { reference } = useLoaderData<typeof loader>();
  return (
    <>
      <p className="breadcrumb">Market Data / Metals</p>
      <h1>{reference.name}</h1>
      <p className="muted">
        {reference.metal} · source {reference.source}
      </p>
      <div className="empty-state">
        <p>
          Prices arrive with the Market Data module. Each price will show{' '}
          <KnownBadge status="known" /> when it is published for that date, or{' '}
          <KnownBadge status="last_known" /> when the latest earlier price is used.
        </p>
      </div>
    </>
  );
}
