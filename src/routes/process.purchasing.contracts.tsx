import { useLoaderData } from 'react-router';
import { ContractsList } from '../contracts/ContractsList';
import { contractsLoader } from '../contracts/route';

export const handle = { title: 'Purchase contracts · Hedgile' };

export const loader = contractsLoader('purchase');

export default function PurchaseContracts() {
  return <ContractsList {...useLoaderData<typeof loader>()} />;
}
