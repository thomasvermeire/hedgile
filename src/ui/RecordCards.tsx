import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Form, Link, useFetcher } from 'react-router';
import { SegmentedControl } from './SegmentedControl';

/**
 * The master data record pages (company, material, customer, vendor): a header, a two-item menu
 * and stacked cards. A card shows one row of four values; Edit turns just that card into a form
 * with Cancel and Save at its bottom (design: Company, Material and Customer artboards).
 */

export type Errors = Partial<Record<string, string>>;

/** What a card's Save answers: field errors to show in the card, or the card that was saved. */
export interface CardResult {
  errors?: Errors;
  saved?: string;
}

/** The first card whose fields hold an error, so the page opens it for editing. */
export function cardWithErrors(
  errors: Errors,
  fieldsByCard: Record<string, readonly string[]>
): string | null {
  const cards = Object.keys(fieldsByCard);
  for (const [field, message] of Object.entries(errors)) {
    if (!message) continue;
    const owner = cards.find((card) =>
      fieldsByCard[card]?.some((f) => field === f || field.startsWith(`${f}.`))
    );
    return owner ?? cards[0] ?? null;
  }
  return null;
}

export function RecordHeader({
  section,
  sectionUrl,
  title,
  code,
}: {
  section: string;
  sectionUrl: string;
  title: string;
  /** The number or code beside the name, in grey. */
  code?: string | undefined;
}) {
  return (
    <header className="mdr-header">
      <div className="mdr-header__text">
        <p className="mdr-crumb">
          Master data › <Link to={sectionUrl}>{section}</Link>
        </p>
        <div className="mdr-title">
          <h1>{title}</h1>
          {code && <span className="mdr-code">{code}</span>}
        </div>
      </div>
      <Link to={sectionUrl} className="mdr-button">
        Back to list
      </Link>
    </header>
  );
}

/** General, and the related records ("Plants and storage locations", "Used in contracts", "Contracts"). */
export function RecordMenu({
  label,
  related,
  active,
  onChange,
  errorOn,
}: {
  label: string;
  related: string;
  active: 'general' | 'related';
  onChange: (id: 'general' | 'related') => void;
  /** A card on General holds an error: General shows the dot. */
  errorOn?: boolean;
}) {
  return (
    <SegmentedControl
      label={label}
      segments={[
        { id: 'general', label: 'General', hasError: Boolean(errorOn) },
        { id: 'related', label: related },
      ]}
      active={active}
      onChange={(id) => onChange(id === 'related' ? 'related' : 'general')}
    />
  );
}

export interface CardValue {
  label: string;
  value: ReactNode;
}

/** One row of at most four values; an empty one reads "Not set" in grey. */
export function ValueRow({ values }: { values: CardValue[] }) {
  return (
    <dl className="mdr-g4">
      {values.map((v) => {
        const empty = v.value === null || v.value === undefined || v.value === '';
        return (
          <div key={v.label}>
            <dt className="mdr-lbl">{v.label}</dt>
            <dd className={empty ? 'mdr-val mdr-val--muted' : 'mdr-val'}>
              {empty ? 'Not set' : v.value}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** A card of the related records (a plant, a contract): title, optional aside and one row of values. */
export function RelatedCard({
  title,
  aside,
  values,
  label,
}: {
  title: ReactNode;
  aside?: ReactNode;
  values: CardValue[];
  label: string;
}) {
  return (
    <section className="mdr-card" aria-label={label}>
      <div className="mdr-card__head">
        <h3>{title}</h3>
        {aside}
      </div>
      <ValueRow values={values} />
    </section>
  );
}

/**
 * One card of the General menu. In view it lists its values with an Edit button; while `editing`
 * it is a form (blue outline) with the fields from `edit`, three per row, and Cancel / Save at the
 * bottom. The form posts only this card's fields (`intent=card`, `card`, `id`) to the route's
 * action; a saved answer closes it, field errors stay in the card. `create` shows the fields with
 * no buttons of their own, for the page's one create form.
 */
export function InfoCard({
  cardId,
  title,
  values,
  editing,
  onEdit,
  onClose,
  recordId,
  edit,
  editFooter,
  create = false,
  errors = {},
  readOnly = false,
}: {
  cardId: string;
  title: string;
  values: CardValue[];
  editing: boolean;
  onEdit: () => void;
  onClose: () => void;
  recordId?: string | undefined;
  /** The fields of the card's form; `errors` are the page's and this card's server answers. */
  edit: (errors: Errors) => ReactNode;
  /** Left of Cancel and Save (e.g. "+ Add element"). */
  editFooter?: ReactNode;
  create?: boolean;
  errors?: Errors;
  readOnly?: boolean;
}) {
  const fetcher = useFetcher<CardResult>();
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (fetcher.state === 'idle' && fetcher.data?.saved === cardId) close.current();
  }, [fetcher.state, fetcher.data, cardId]);
  const shown: Errors = { ...errors, ...(fetcher.data?.errors ?? {}) };

  if (create) {
    return (
      <section className="mdr-card mdr-card--editing" aria-label={title}>
        <div className="mdr-card__head">
          <h3>{title}</h3>
        </div>
        <div className="mdr-g3">{edit(shown)}</div>
      </section>
    );
  }
  if (!editing) {
    return (
      <section className="mdr-card" aria-label={title}>
        <div className="mdr-card__head">
          <h3>{title}</h3>
          {!readOnly && (
            <button type="button" className="mdr-button mdr-button--small" onClick={onEdit}>
              Edit
            </button>
          )}
        </div>
        <ValueRow values={values} />
      </section>
    );
  }
  return (
    <section className="mdr-card mdr-card--editing" aria-label={title}>
      <div className="mdr-card__head">
        <h3>{title}</h3>
      </div>
      <fetcher.Form method="post" noValidate>
        <input type="hidden" name="intent" value="card" />
        <input type="hidden" name="card" value={cardId} />
        {recordId && <input type="hidden" name="id" value={recordId} />}
        <div className="mdr-g3">{edit(shown)}</div>
        <div className="mdr-card__actions">
          <span>{editFooter}</span>
          <span className="mdr-card__buttons">
            <button type="button" className="mdr-button" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="mdr-button mdr-button--primary"
              disabled={fetcher.state !== 'idle'}
            >
              Save
            </button>
          </span>
        </div>
      </fetcher.Form>
    </section>
  );
}

/** A labelled text input of a card form: 44 px high, error underneath. */
export function CardField({
  label,
  name,
  defaultValue,
  placeholder,
  type = 'text',
  disabled,
  hint,
  error,
  required,
}: {
  label: string;
  name: string;
  defaultValue?: string | null | undefined;
  /** Starts with "e.g." or reads "Optional": never something that looks like a value. */
  placeholder?: string;
  type?: string;
  disabled?: boolean;
  hint?: string;
  error?: string | undefined;
  required?: boolean;
}) {
  const id = useId();
  return (
    <div className="mdr-f">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={disabled ? undefined : name}
        type={type}
        defaultValue={defaultValue ?? ''}
        placeholder={placeholder}
        disabled={disabled}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
      />
      {hint && !error && (
        <small id={`${id}-hint`} className="mdr-hint">
          {hint}
        </small>
      )}
      {error && (
        <small id={`${id}-error`} className="field__error">
          {error}
        </small>
      )}
    </div>
  );
}

/** A labelled select of a card form: 44 px high. A blank first option stands for "not set". */
export function CardSelect({
  label,
  name,
  defaultValue,
  options,
  blank,
  disabled,
  hint,
  error,
}: {
  label: string;
  name: string;
  defaultValue?: string | null | undefined;
  options: { value: string; label: string }[];
  blank?: string;
  disabled?: boolean;
  hint?: string;
  error?: string | undefined;
}) {
  const id = useId();
  return (
    <div className="mdr-f">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        name={disabled ? undefined : name}
        defaultValue={defaultValue ?? ''}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
      >
        {blank !== undefined && <option value="">{blank}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && !error && (
        <small id={`${id}-hint`} className="mdr-hint">
          {hint}
        </small>
      )}
      {error && (
        <small id={`${id}-error`} className="field__error">
          {error}
        </small>
      )}
    </div>
  );
}

/** The cards of a page, stacked; `create` wraps them in nothing (the page owns the create form). */
export function CardStack({ children }: { children: ReactNode }) {
  return <div className="mdr-stack">{children}</div>;
}

/** The page's one create form: every card open for typing, Cancel and Create at the bottom. */
export function CreateForm({
  children,
  createLabel,
  cancelTo,
  hasErrors,
  formId,
}: {
  children: ReactNode;
  createLabel: string;
  cancelTo: string;
  hasErrors: boolean;
  formId: string;
}) {
  return (
    <Form method="post" id={formId} noValidate className="mdr-stack">
      {hasErrors && (
        <p role="alert" className="field__error">
          Check the fields marked in red.
        </p>
      )}
      {children}
      <div className="mdr-card__buttons mdr-create-actions">
        <Link to={cancelTo} className="mdr-button">
          Cancel
        </Link>
        <button type="submit" className="mdr-button mdr-button--primary">
          {createLabel}
        </button>
      </div>
    </Form>
  );
}

export function RecordPageShell({ children }: { children: ReactNode }) {
  return <div className="mdr-page">{children}</div>;
}
