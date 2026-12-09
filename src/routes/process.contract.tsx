import { useActionData, useLoaderData } from 'react-router';
import { ContractOverviewPage } from '../contracts/ContractOverviewPage';
import { contractLoader, contractSaveAction } from '../contracts/route';

export const handle = { title: 'Contract · Hedgile' };

export const loader = contractLoader;
export const action = contractSaveAction;

export default function ContractOverviewRoute() {
  const { overview, pickers, contractValue } = useLoaderData<typeof loader>();
  const result = useActionData<{ errors?: Record<string, string> }>();
  return (
    <ContractOverviewPage
      overview={overview}
      pickers={pickers}
      contractValue={contractValue}
      errors={result?.errors}
    />
  );
}
