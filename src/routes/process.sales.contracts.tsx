import { useLoaderData } from 'react-router';
import { ContractsList } from '../contracts/ContractsList';
import { contractsLoader } from '../contracts/route';

export const handle = { title: 'Sales contracts · Hedgile' };

export const loader = contractsLoader('sales');

export default function SalesContracts() {
  return <ContractsList {...useLoaderData<typeof loader>()} />;
}
