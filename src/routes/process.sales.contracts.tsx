import { useActionData, useLoaderData } from 'react-router';
import { ContractsPage } from '../contracts/ContractsPage';
import { contractsAction, contractsLoader } from '../contracts/route';

export const handle = { title: 'Sales contracts · Hedgile' };

export const loader = contractsLoader('sales');
export const action = contractsAction('sales');

export default function SalesContracts() {
  const data = useLoaderData<typeof loader>();
  const result = useActionData<{ errors?: Record<string, string> }>();
  return <ContractsPage {...data} errors={result?.errors} />;
}
