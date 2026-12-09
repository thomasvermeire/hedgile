import { useActionData, useLoaderData } from 'react-router';
import { NewContractPage } from '../contracts/ContractOverviewPage';
import { contractNewLoader, contractSaveAction } from '../contracts/route';

export const handle = { title: 'New contract · Hedgile' };

export const loader = contractNewLoader;
export const action = contractSaveAction;

export default function NewContractRoute() {
  const { direction, pickers } = useLoaderData<typeof loader>();
  const result = useActionData<{ errors?: Record<string, string> }>();
  return <NewContractPage direction={direction} pickers={pickers} errors={result?.errors} />;
}
