import {
  Form,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import { PriceAverages } from '../prices/PriceAverages';
import { PriceChart } from '../prices/PriceChart';
import { PriceEntryRow } from '../prices/PriceEntryRow';
import { PriceFilePanel } from '../prices/PriceFilePanel';
import { PriceSourceInfo } from '../prices/PriceSourceInfo';
import { PriceTable } from '../prices/PriceTable';
import type { PricePage, UploadReport } from '../prices/types';
import { api } from '../web/api';

const ENTRY_FORM = 'price-entry';

export async function loader({ params }: LoaderFunctionArgs) {
  return api.get<PricePage>(
    `/market-data/metals/${encodeURIComponent(params.referenceId ?? '')}/prices`
  );
}

type ActionResult = {
  kind: 'entry' | 'upload';
  errors: Partial<Record<string, string>>;
  report?: UploadReport;
};

export async function action({ request, params }: ActionFunctionArgs): Promise<ActionResult> {
  const form = await request.formData();
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === 'string' ? value : '';
  };
  const referenceId = params.referenceId ?? '';
  if (text('intent') === 'upload') {
    const body = new FormData();
    const file = form.get('file');
    if (file instanceof File) body.append('file', file);
    if (text('scope') !== 'all') body.append('referenceId', referenceId);
    const result = await api.upload<UploadReport>('/market-data/prices/upload', body);
    return result.ok
      ? { kind: 'upload', errors: {}, report: result.data }
      : { kind: 'upload', errors: result.errors };
  }
  const result = await api.post<{ id: string }>(
    `/market-data/metals/${encodeURIComponent(referenceId)}/prices`,
    { date: text('date'), value: text('value'), postingDate: text('postingDate') }
  );
  return { kind: 'entry', errors: result.ok ? {} : result.errors };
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
      <Form method="post" id={ENTRY_FORM}>
        <input type="hidden" name="intent" value="add-price" />
      </Form>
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
            errors={actionData?.kind === 'entry' ? actionData.errors : undefined}
            saving={
              navigation.state === 'submitting' &&
              navigation.formData?.get('intent') === 'add-price'
            }
          />
        }
      />
      <PriceAverages averages={page.averages} unitLabel={page.unitLabel} />
      <PriceFilePanel
        referenceId={reference.id}
        referenceName={reference.name}
        saving={
          navigation.state === 'submitting' && navigation.formData?.get('intent') === 'upload'
        }
        report={actionData?.report ?? null}
        errors={actionData?.kind === 'upload' ? actionData.errors : undefined}
      />
    </>
  );
}
