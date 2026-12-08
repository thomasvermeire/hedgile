import { Pencil } from 'lucide-react';
import {
  data,
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
} from 'react-router';
import type { BookMetal } from '../books/book-metal';
import { periodInput, unitsInput } from '../books/inputs';
import { MetalCard } from '../books/MetalCard';
import { isPastPeriod } from '../books/periods';
import { MetalPicker } from '../books/MetalPicker';
import { Combobox } from '../ui/Combobox';
import { Field } from '../ui/Field';
import { parseForm } from '../utils/forms';
import { api, type FieldErrors } from '../web/api';

const statusOptions = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

export const handle = { title: 'Books · Settings · Hedgile' };

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const { metals, today, isAdmin, organisationName, baseCurrency } = await api.get<{
    metals: BookMetal[];
    today: string;
    isAdmin: boolean;
    organisationName: string;
    baseCurrency: string;
  }>('/books');
  const periodId = url.searchParams.get('period');
  const addFor = url.searchParams.get('add');
  const editing = periodId
    ? (metals
        .flatMap((m) => m.periods.map((p) => ({ metal: m, period: p })))
        .find((x) => x.period.id === periodId) ?? null)
    : null;
  if (periodId && !editing) throw data('Not found', { status: 404 });
  const adding = addFor ? (metals.find((m) => m.id === addFor) ?? null) : null;
  if (addFor && !adding) throw data('Not found', { status: 404 });
  return {
    metals,
    today,
    isAdmin,
    organisationName,
    baseCurrency,
    picking: url.searchParams.has('pick'),
    editing: editing && {
      metalName: editing.metal.name,
      period: editing.period,
      locked: isPastPeriod(editing.period, today),
    },
    adding: adding && { id: adding.id, name: adding.name },
  };
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const intent = form.get('intent');
  const id = form.get('id');
  let result;
  if (intent === 'activate-many') {
    // Only the confirm step of the picker posts this.
    const symbols = form.getAll('symbol').filter((v): v is string => typeof v === 'string');
    if (symbols.length === 0) return { errors: { symbol: 'Choose at least one metal' } };
    result = await api.post('/books/activate-many', { symbols });
  } else if (intent === 'units') {
    const parsed = parseForm(unitsInput, form);
    if (!parsed.ok) return { errors: parsed.errors };
    if (typeof id !== 'string') throw data('Not found', { status: 404 });
    result = await api.put(`/books/${encodeURIComponent(id)}/units`, parsed.data);
  } else if (intent === 'period-add' || intent === 'period-update') {
    const parsed = parseForm(periodInput, form);
    if (!parsed.ok) return { errors: parsed.errors };
    if (typeof id !== 'string') throw data('Not found', { status: 404 });
    result =
      intent === 'period-add'
        ? await api.post(`/books/${encodeURIComponent(id)}/periods`, parsed.data)
        : await api.put(`/books/periods/${encodeURIComponent(id)}`, parsed.data);
  } else {
    throw data('Unknown action', { status: 400 });
  }
  if (!result.ok) return { errors: result.errors };
  return redirect('/settings/books');
}

export default function Books() {
  const {
    metals,
    today: todayDate,
    isAdmin,
    organisationName,
    baseCurrency,
    picking,
    editing,
    adding,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<{ errors: FieldErrors }>();
  const errors: Partial<Record<string, string>> = actionData?.errors ?? {};
  const busy = useNavigation().state === 'submitting';
  const panel = editing ?? adding;
  const pageError = errors.symbol ?? errors.form ?? errors.baseUom ?? errors.baseCurrency;

  return (
    <>
      <p className="breadcrumb">Settings</p>
      <h1>Books</h1>
      <section className="card-list" aria-label="Active metals">
        <header className="card-list__header">
          <h2>Active metals</h2>
          {isAdmin && (
            <Link
              to={picking ? '/settings/books' : '?pick'}
              className="icon-button"
              aria-label={picking ? 'Close the periodic table' : 'Choose metals'}
              title={picking ? 'Close the periodic table' : 'Choose metals'}
            >
              <Pencil aria-hidden="true" size={16} />
            </Link>
          )}
        </header>
        {pageError && !picking && (
          <p className="field__error" role="alert">
            {pageError}
          </p>
        )}
        {metals.length === 0 ? (
          <p className="muted">
            No metals yet.{isAdmin ? ' Use the pencil to pick one from the periodic table.' : ''}
          </p>
        ) : (
          <ul className="card-list__grid">
            {metals.map((m) => (
              <MetalCard key={m.id} metal={m} today={todayDate} isAdmin={isAdmin} busy={busy} />
            ))}
          </ul>
        )}
      </section>
      {picking && isAdmin && (
        <MetalPicker
          activeSymbols={metals.filter((m) => m.activeToday).map((m) => m.symbol)}
          organisationName={organisationName}
          baseCurrency={baseCurrency}
          closeTo="/settings/books"
          busy={busy}
          error={pageError}
        />
      )}
      {panel && isAdmin && (
        <Form method="post" className="panel-form" key={editing?.period.id ?? adding?.id}>
          <h2>
            {editing ? `Edit ${editing.metalName} period` : `Add a period to ${adding?.name ?? ''}`}
          </h2>
          <input type="hidden" name="intent" value={editing ? 'period-update' : 'period-add'} />
          <input type="hidden" name="id" value={editing ? editing.period.id : adding?.id} />
          {editing?.locked ? (
            <>
              <input type="hidden" name="status" value={editing.period.status} />
              <p className="muted">
                This period has ended: its status ({editing.period.status}) can no longer change.
              </p>
            </>
          ) : (
            <Combobox
              label="Status"
              name="status"
              options={statusOptions}
              defaultValue={editing?.period.status ?? 'active'}
              required
            />
          )}
          {errors.status && <p className="field__error">{errors.status}</p>}
          <Field
            label="From"
            name="validFrom"
            type="date"
            defaultValue={editing?.period.validFrom ?? todayDate}
            error={errors.validFrom}
            required
          />
          <Field
            label="To (empty = open-ended)"
            name="validTo"
            type="date"
            defaultValue={editing?.period.validTo}
            error={errors.validTo}
          />
          <div className="form-actions">
            <button type="submit" className="button button--primary" disabled={busy}>
              Save
            </button>
            <Link to="/settings/books" className="button">
              Cancel
            </Link>
          </div>
        </Form>
      )}
    </>
  );
}
