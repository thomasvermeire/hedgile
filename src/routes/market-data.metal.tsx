import {
  Form,
  useActionData,
  useSubmit,
  useLoaderData,
  useNavigation,
  useOutletContext,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import { Breadcrumb } from '../ui/PageHeader';
import { PriceAverages } from '../prices/PriceAverages';
import { PriceMonthTiles } from '../prices/PriceMonthTiles';
import { splitReferenceName } from '../prices/price-units';
import { PriceChart } from '../prices/PriceChart';
import { PriceEntryRow } from '../prices/PriceEntryRow';
import { PriceFilePanel } from '../prices/PriceFilePanel';
import { RunValuationOffer } from '../prices/RunValuationOffer';
import { PriceSourceInfo } from '../prices/PriceSourceInfo';
import { PriceTable } from '../prices/PriceTable';
import type { PricePage, UploadReport } from '../prices/types';
import type { SessionInfo } from '../navigation/session';
import { api } from '../web/api';

const ENTRY_FORM = 'price-entry';

export async function loader({ params }: LoaderFunctionArgs) {
  return api.get<PricePage>(
    `/market-data/metals/${encodeURIComponent(params.referenceId ?? '')}/prices`
  );
}

type ActionResult = {
  kind: 'entry' | 'upload' | 'review';
  /** The flagged price a review action was for, so its error is shown under it. */
  priceId?: string;
  errors: Partial<Record<string, string>>;
  report?: UploadReport;
  /** The price that was just saved: the date offered as run date for a valuation run. */
  saved?: { date: string; postingDate: string };
};

export async function action({ request, params }: ActionFunctionArgs): Promise<ActionResult> {
  const form = await request.formData();
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === 'string' ? value : '';
  };
  const referenceId = params.referenceId ?? '';
  const review = text('intent');
  if (review === 'accept' || review === 'correct' || review === 'explain') {
    const priceId = text('priceId');
    const path = `/market-data/prices/${encodeURIComponent(priceId)}/${review}`;
    const result =
      review === 'correct' ? await api.post(path, { value: text('value') }) : await api.post(path);
    return result.ok
      ? { kind: 'review', priceId, errors: {} }
      : { kind: 'review', priceId, errors: result.errors };
  }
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
  return result.ok
    ? {
        kind: 'entry',
        errors: {},
        saved: { date: text('date'), postingDate: text('postingDate') },
      }
    : { kind: 'entry', errors: result.errors };
}

export const handle = { title: 'Metal · Market Data · Hedgile' };

export default function MetalReference() {
  const page = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submit = useSubmit();
  const laimonEnabled = useOutletContext<SessionInfo | undefined>()?.laimonEnabled ?? true;
  const { reference } = page;
  const { title, code } = splitReferenceName(reference.name);
  const reviewing =
    navigation.state === 'submitting' ? String(navigation.formData?.get('priceId') ?? '') : null;
  return (
    <div className="mp-page">
      <header className="mp-head">
        <div className="mp-head__title">
          <Breadcrumb items={[{ label: 'Market data' }, { label: 'Metals' }]} />
          <div className="mp-head__line">
            <h1>{title}</h1>
            <span className="mp-head__meta">
              {[code, reference.metal, reference.source, page.unitLabel]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        </div>
        <PriceSourceInfo source={page.source} />
      </header>
      <PriceMonthTiles averages={page.averages} unitLabel={page.unitLabel} />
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
        review={{
          onAccept: (priceId) => submit({ intent: 'accept', priceId }, { method: 'post' }),
          onCorrect: (priceId, value) =>
            submit({ intent: 'correct', priceId, value }, { method: 'post' }),
          onExplain: (priceId) => submit({ intent: 'explain', priceId }, { method: 'post' }),
          laimonEnabled,
          errors:
            actionData?.kind === 'review' && actionData.priceId
              ? { [actionData.priceId]: Object.values(actionData.errors).join(' ') }
              : {},
          busyId: reviewing,
        }}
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
      {actionData?.kind === 'entry' && actionData.saved ? (
        <RunValuationOffer
          key={`${actionData.saved.date}-${actionData.saved.postingDate}`}
          date={actionData.saved.date}
          postingDate={actionData.saved.postingDate}
        />
      ) : null}
      <div className="mp-bottom">
        <PriceAverages averages={page.averages} unitLabel={page.unitLabel} />
        <PriceFilePanel
          referenceId={reference.id}
          referenceLabel={code ?? reference.name}
          saving={
            navigation.state === 'submitting' && navigation.formData?.get('intent') === 'upload'
          }
          report={actionData?.report ?? null}
          errors={actionData?.kind === 'upload' ? actionData.errors : undefined}
        />
      </div>
    </div>
  );
}
