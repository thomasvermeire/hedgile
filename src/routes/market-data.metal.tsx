import {
  Form,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import { PriceChart } from '../prices/PriceChart';
import { PriceEntryRow } from '../prices/PriceEntryRow';
import { PriceSourceInfo } from '../prices/PriceSourceInfo';
import { PriceTable } from '../prices/PriceTable';
import type { PricePage } from '../prices/types';
import { api } from '../web/api';

const ENTRY_FORM = 'price-entry';

export async function loader({ params }: LoaderFunctionArgs) {
  return api.get<PricePage>(
    `/market-data/metals/${encodeURIComponent(params.referenceId ?? '')}/prices`
  );
}

export async function action({ request, params }: ActionFunctionArgs) {
  const form = await request.formData();
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === 'string' ? value : '';
  };
  const result = await api.post<{ id: string }>(
    `/market-data/metals/${encodeURIComponent(params.referenceId ?? '')}/prices`,
    { date: text('date'), value: text('value'), postingDate: text('postingDate') }
  );
  return result.ok ? { errors: {} } : { errors: result.errors };
}

export const handle = { title: 'Metal · Market Data · Hedgile' };

export default function MetalReference() {
  const page = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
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
      <Form method="post" id={ENTRY_FORM} />
      <PriceTable
        prices={page.prices}
        unitLabel={page.unitLabel}
        entryRow={
          // key: a saved price moves the proposal to the next date, so the row starts afresh
          <PriceEntryRow
            key={page.entry.nextDate ?? 'none'}
            formId={ENTRY_FORM}
            entry={page.entry}
            unitLabel={page.unitLabel}
            errors={actionData?.errors}
            saving={navigation.state === 'submitting'}
          />
        }
      />
    </>
  );
}
