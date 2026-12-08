import { useActionData, useLoaderData } from 'react-router';
import { ContractsPage } from '../contracts/ContractsPage';
import { contractsAction, contractsLoader } from '../contracts/route';

export const handle = { title: 'Purchase contracts · Hedgile' };

export const loader = contractsLoader('purchase');
export const action = contractsAction('purchase');

export default function PurchaseContracts() {
  const data = useLoaderData<typeof loader>();
  const result = useActionData<{ errors?: Record<string, string> }>();
  return <ContractsPage {...data} errors={result?.errors} />;
}
