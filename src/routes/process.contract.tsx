import { data, useLoaderData, type LoaderFunctionArgs } from 'react-router';
import { ContractOverviewPage } from '../contracts/ContractOverviewPage';
import type { ContractOverview } from '../contracts/overview';
import { api } from '../web/api';

export const handle = { title: 'Contract · Hedgile' };

export async function loader({ params }: LoaderFunctionArgs) {
  if (!params.contractId) throw data('Not found', { status: 404 });
  return api.get<ContractOverview>(`/contracts/${encodeURIComponent(params.contractId)}/overview`);
}

export default function ContractOverviewRoute() {
  return <ContractOverviewPage overview={useLoaderData<typeof loader>()} />;
}
