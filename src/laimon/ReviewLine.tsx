import { Pencil, X } from 'lucide-react';
import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { chipGlyph, type SourceStatus } from './review-mode';

/**
 * The building blocks of the review screen: values read from the PDF are shown read-only and every
 * line has a small pencil that opens just that line for editing (Cancel / Save). A line opens by
 * itself when it is new, empty, flagged to check or has a server error. The form inputs keep their
 * names whether the line is read-only (hidden inputs hold the values) or open (real inputs), so the
 * confirm body is the same either way.
 */

export type Values = Record<string, string>;
type Errors = Partial<Record<string, string>>;

/** What every card and line of the review screen needs from the screen. */
export interface ReviewEnv {
  errors: Errors;
  /** The first error message among the keys. */
  error: (...keys: string[]) => string | undefined;
  /** A line was saved with other values: the screen is changed and its counts are worked out again. */
  onCommit: (names: string[], values?: Record<string, string>) => void;
}

const Env = createContext<ReviewEnv | null>(null);
export const ReviewEnvProvider = Env.Provider;

function useEnv(): ReviewEnv {
  const env = useContext(Env);
  if (!env) throw new Error('A review line needs the review screen around it');
  return env;
}

/** The pill of a card: a button with a glyph and a text, so colour is never the only signal. */
export function SourcePill({
  status,
  text,
  label,
  selected,
  onSelect,
}: {
  status: SourceStatus;
  text: string;
  label: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className={`rv-chip rv-chip--${status}`}
      aria-pressed={selected}
      aria-label={`Source of ${label}: ${text}`}
      onClick={onSelect}
    >
      <span aria-hidden="true" className="rv-chip__glyph">
        {chipGlyph[status]}
      </span>
      {text}
    </button>
  );
}

/** A card of the review screen: title, a hint, the source pill at the top right, then its lines. */
export function ReviewCard({
  title,
  subtitle,
  pill,
  wide = false,
  children,
}: {
  title: string;
  subtitle?: string;
  pill?: ReactNode;
  /** Full width of the page (the saved contract's tables), instead of the form column. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={wide ? 'rv-card rv-card--wide' : 'rv-card'} aria-label={title}>
      <header className="rv-card__head">
        <div className="rv-card__titles">
          <h3>{title}</h3>
          {subtitle && <p className="muted">{subtitle}</p>}
        </div>
        {pill}
      </header>
      <div className="rv-card__body">{children}</div>
    </section>
  );
}

export function PencilButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="rv-pencil"
      aria-label={`Edit ${label}`}
      title={`Edit ${label}`}
      onClick={onClick}
    >
      <Pencil aria-hidden="true" size={14} />
    </button>
  );
}

export function RemoveIcon({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="rv-pencil" aria-label={label} title={label} onClick={onClick}>
      <X aria-hidden="true" size={14} />
    </button>
  );
}

function EditActions({ onCancel, onSave }: { onCancel: () => void; onSave: () => void }) {
  return (
    <div className="rv-line__actions">
      <button type="button" className="button" onClick={onCancel}>
        Cancel
      </button>
      <button type="button" className="button button--primary" onClick={onSave}>
        Save
      </button>
    </div>
  );
}

/** The values of the named inputs inside a box, laid over what was there. */
function readInputs(box: HTMLElement | null, names: Record<string, string>, base: Values): Values {
  const next = { ...base };
  box?.querySelectorAll<HTMLInputElement>('[name]').forEach((el) => {
    for (const [field, name] of Object.entries(names)) {
      if (el.name === name) next[field] = el.value;
    }
  });
  return next;
}

const same = (a: Values, b: Values) => Object.keys(a).every((k) => a[k] === b[k]);

/**
 * One line: label, value, pencil. `names` maps each value of the line to the form input name it is
 * posted under; `edit` draws the inputs (starting from the saved values) when the line is open.
 */
export function ReviewLine({
  label,
  names,
  initial,
  openAtStart,
  errorKeys,
  display,
  hint,
  edit,
  onSaved,
}: {
  label: string;
  names: Record<string, string>;
  initial: Values;
  /** Open without a click: the line is empty or flagged to check. */
  openAtStart: boolean;
  errorKeys: readonly string[];
  display: (values: Values) => string;
  /** A grey note after the value ("YOUR REFERENCE NO"), also when the value is not set. */
  hint?: string;
  edit: (values: Values) => ReactNode;
  onSaved?: (values: Values) => void;
}) {
  const env = useEnv();
  const hasError = errorKeys.some((k) => env.errors[k]);
  const [editing, setEditing] = useState(openAtStart || hasError);
  const [values, setValues] = useState<Values>(initial);
  const [seenErrors, setSeenErrors] = useState(env.errors);
  const box = useRef<HTMLDivElement>(null);
  if (seenErrors !== env.errors) {
    setSeenErrors(env.errors);
    if (hasError) setEditing(true);
  }

  function save() {
    const next = readInputs(box.current, names, values);
    const changed = !same(next, values);
    setValues(next);
    setEditing(false);
    if (changed) {
      env.onCommit(
        Object.values(names),
        Object.fromEntries(Object.entries(names).map(([field, name]) => [name, next[field] ?? '']))
      );
      onSaved?.(next);
    }
  }

  if (editing) {
    return (
      <div
        className="rv-line rv-line--editing"
        ref={box}
        role="group"
        aria-label={`Editing ${label}`}
      >
        <div className="rv-line__inputs">{edit(values)}</div>
        <EditActions onCancel={() => setEditing(false)} onSave={save} />
      </div>
    );
  }
  const text = display(values);
  return (
    <div className="rv-line">
      <span className="rv-line__label">{label}</span>
      <span className="rv-line__value">
        {text || <span className="muted">Not set</span>}
        {hint && <span className="muted"> · {hint}</span>}
      </span>
      <PencilButton label={label} onClick={() => setEditing(true)} />
      {Object.entries(names).map(([field, name]) => (
        <input key={name} type="hidden" name={name} value={values[field] ?? ''} />
      ))}
    </div>
  );
}

/**
 * A line that is only shown (the saved contract page's overview and its posting date): the same label
 * and value layout as a ReviewLine, without a pencil and without inputs.
 */
export function StaticLine({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="rv-line rv-line--static">
      <span className="rv-line__label">{label}</span>
      <span className="rv-line__value">
        {children === '' || children == null ? <span className="muted">Not set</span> : children}
        {hint && <span className="muted"> · {hint}</span>}
      </span>
    </div>
  );
}

/**
 * One row of a table (`<prefix>.<index>.<field>`): cells, a pencil and a remove button; open, it is
 * one editing row. A row that was just added opens at once, and Cancel on it takes it away again.
 */
export function ReviewRow({
  prefix,
  index,
  fields,
  initial,
  fresh,
  openAtStart,
  errorKeys,
  label,
  cells,
  edit,
  columns,
  removable = true,
  overrides,
  normalise,
  onRemove,
  onSaved,
}: {
  prefix: string;
  index: number;
  fields: readonly string[];
  initial: Values;
  /** Added by the person on this page: it opens at once and Cancel removes it. */
  fresh: boolean;
  openAtStart: boolean;
  errorKeys: readonly string[];
  /** What the pencil and remove buttons name ("Ni"). */
  label: string;
  cells: (values: Values) => ReactNode[];
  edit: (values: Values, nameOf: (field: string) => string) => ReactNode;
  columns: number;
  /** A row that cannot be removed has no remove button (a metal's final pricing line). */
  removable?: boolean;
  /** Values the screen decides (posted instead of the row's own, e.g. the card's metal reference). */
  overrides?: Values;
  /** What a saved row is tidied to (values the chosen rule does not use are cleared). */
  normalise?: (values: Values) => Values;
  onRemove: () => void;
  onSaved?: (values: Values) => void;
}) {
  const env = useEnv();
  const nameOf = (field: string) => `${prefix}.${index}.${field}`;
  const names = Object.fromEntries(fields.map((f) => [f, nameOf(f)]));
  const hasError = errorKeys.some((k) => env.errors[k]);
  const [editing, setEditing] = useState(fresh || openAtStart || hasError);
  const [saved, setSaved] = useState(!fresh);
  const [values, setValues] = useState<Values>(initial);
  const [seenErrors, setSeenErrors] = useState(env.errors);
  const box = useRef<HTMLTableCellElement>(null);
  if (seenErrors !== env.errors) {
    setSeenErrors(env.errors);
    if (hasError) setEditing(true);
  }

  function save() {
    const read = readInputs(box.current, names, values);
    const next = normalise ? normalise(read) : read;
    const changed = !same(next, values) || !saved;
    setValues(next);
    setSaved(true);
    setEditing(false);
    if (changed) {
      env.onCommit([prefix, ...Object.values(names)]);
      onSaved?.(next);
    }
  }
  function cancel() {
    if (!saved) onRemove();
    else setEditing(false);
  }

  if (editing) {
    return (
      <tr className="rv-row rv-row--editing">
        <td colSpan={columns} ref={box}>
          <div className="rv-line__inputs">{edit(values, nameOf)}</div>
          <EditActions onCancel={cancel} onSave={save} />
          {Object.entries(overrides ?? {}).map(([f, v]) => (
            <input key={f} type="hidden" name={nameOf(f)} value={v} />
          ))}
        </td>
      </tr>
    );
  }
  return (
    <tr className="rv-row">
      {cells(values).map((cell, i) => (
        <td key={i}>{cell}</td>
      ))}
      <td className="rv-row__actions">
        <PencilButton label={label} onClick={() => setEditing(true)} />
        {removable && <RemoveIcon label={`Remove ${label}`} onClick={onRemove} />}
        {fields.map((f) => (
          <input key={f} type="hidden" name={nameOf(f)} value={overrides?.[f] ?? values[f] ?? ''} />
        ))}
      </td>
    </tr>
  );
}

export interface KeyedRow<T> {
  key: number;
  line: T;
  /** Added on this page (not read from the PDF). */
  fresh: boolean;
}

/** Rows the person can add and remove; each keeps its own state while the others change. */
export function useKeyedRows<T>(start: readonly T[]) {
  const next = useRef(start.length);
  const [rows, setRows] = useState<KeyedRow<T>[]>(
    start.map((line, key) => ({ key, line, fresh: false }))
  );
  return {
    rows,
    add: (line: T) => setRows((r) => [...r, { key: next.current++, line, fresh: true }]),
    remove: (key: number) => setRows((r) => r.filter((row) => row.key !== key)),
    patch: (key: number, change: Partial<T>) =>
      setRows((r) =>
        r.map((row) => (row.key === key ? { ...row, line: { ...row.line, ...change } } : row))
      ),
  };
}
