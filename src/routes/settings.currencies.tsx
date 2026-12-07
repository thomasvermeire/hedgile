import {
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import { CurrencyCards, type CurrencyEntity } from '../currencies/CurrencyCards';
import { api } from '../web/api';

export const handle = { title: 'Currencies · Settings · Hedgile' };

interface CurrenciesResponse {
  baseCurrency: string;
  entities: CurrencyEntity[];
  canEdit: boolean;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { baseCurrency, entities, canEdit } = await api.get<CurrenciesResponse>('/currencies');
  const editId = new URL(request.url).searchParams.get('edit');
  return {
    baseCurrency,
    entities,
    canEdit,
    editingId: editId && entities.some((e) => e.id === editId) ? editId : null,
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const companyId = String(form.get('companyId') ?? '').trim();
  if (!companyId) return { error: 'Choose a legal entity' };
  const result = await api.put(
    `/currencies/companies/${encodeURIComponent(companyId)}/reporting-currency`,
    {
      reportingCurrency: String(form.get('reportingCurrency') ?? ''),
    }
  );
  if (!result.ok) {
    return {
      error: result.errors.reportingCurrency ?? result.errors.companyId ?? 'Check the input',
    };
  }
  return redirect('/settings/currencies');
}

export default function Currencies() {
  const loaderData = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const busy = useNavigation().state === 'submitting';
  return (
    <>
      <p className="breadcrumb">Settings</p>
      <h1>Currencies</h1>
      <CurrencyCards
        {...loaderData}
        error={actionData && 'error' in actionData ? actionData.error : undefined}
        busy={busy}
      />
    </>
  );
}
