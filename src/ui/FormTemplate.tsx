import { useId, useState, type ReactNode } from 'react';
import { formatDate, parseDisplayDate } from './format';

/**
 * A grouped part of a form: a heading, an optional note on its right, and its fields in a grid of
 * two or three columns (one on a narrow screen).
 */
export function FormSection({
  title,
  subtitle,
  aside,
  columns = 2,
  note,
  children,
}: {
  title: string;
  /** One line under the heading that says what the section is for. */
  subtitle?: ReactNode;
  /** Small text on the heading's right ("Source: ..."). */
  aside?: ReactNode;
  columns?: 1 | 2 | 3;
  /** Explanation under the fields. */
  note?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="form-section" aria-labelledby={id}>
      <div className="form-section__head">
        {subtitle ? (
          <div className="form-section__titles">
            <h2 id={id}>{title}</h2>
            <p className="form-section__subtitle">{subtitle}</p>
          </div>
        ) : (
          <h2 id={id}>{title}</h2>
        )}
        {aside && <div className="form-section__aside">{aside}</div>}
      </div>
      <div className={`form-section__grid form-section__grid--${columns}`}>{children}</div>
      {note && <p className="form-section__note muted">{note}</p>}
    </section>
  );
}

/** Label, hint and error around one control, in the form grid. */
export function FormField({
  label,
  htmlFor,
  error,
  errorId,
  action,
  children,
  wide = false,
  className,
}: {
  label: string;
  htmlFor?: string;
  /** Extra class names of the wrapper. */
  className?: string | undefined;
  error?: string | undefined;
  errorId?: string;
  /** A small control next to the label (the Override link). */
  action?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={`field form-field${wide ? ' form-field--wide' : ''}${className ? ` ${className}` : ''}`}
    >
      <div className="form-field__label">
        <label htmlFor={htmlFor}>{label}</label>
        {action}
      </div>
      {children}
      {error && (
        <p className="field__error" id={errorId}>
          {error}
        </p>
      )}
    </div>
  );
}

/** A number field with its unit as a suffix: a fixed unit (text) or a choice of units (a select). */
export function UnitInput({
  label,
  name,
  value,
  onChange,
  unit,
  units,
  unitName,
  unitValue,
  onUnitChange,
  error,
  placeholder,
  required,
  inputMode = 'decimal',
}: {
  label: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  unit?: string;
  units?: readonly string[];
  unitName?: string;
  unitValue?: string;
  onUnitChange?: (unit: string) => void;
  error?: string | undefined;
  placeholder?: string;
  required?: boolean;
  inputMode?: 'decimal' | 'numeric' | 'text';
}) {
  const id = useId();
  return (
    <FormField label={label} htmlFor={id} error={error} errorId={`${id}-error`}>
      <span className="unit-input">
        <input
          id={id}
          name={name}
          inputMode={inputMode}
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
        {units ? (
          <select
            aria-label={`${label} unit`}
            name={unitName}
            value={unitValue}
            onChange={(e) => onUnitChange?.(e.target.value)}
          >
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        ) : (
          <span className="unit-input__unit">{unit}</span>
        )}
      </span>
    </FormField>
  );
}

/**
 * A value the program works out, shown live and read-only, with an Override link. Overriding swaps it
 * for an input (the person's own figure, which the server stores and flags); "Use calculated value"
 * goes back. The figure shown here is for display only: the server calculates what is stored.
 */
export function CalculatedField({
  label,
  name,
  value,
  unit,
  overridden,
  overrideValue,
  onOverrideValueChange,
  onOverride,
  onRevert,
  error,
}: {
  label: string;
  /** Name of the override input (it is only submitted while overridden). */
  name: string;
  /** The calculated figure, as text. */
  value: string;
  unit: string;
  overridden: boolean;
  overrideValue: string;
  onOverrideValueChange: (value: string) => void;
  onOverride: () => void;
  onRevert: () => void;
  error?: string | undefined;
}) {
  const id = useId();
  return (
    <FormField
      label={label}
      htmlFor={overridden ? id : undefined}
      error={error}
      errorId={`${id}-error`}
      action={
        overridden ? (
          <button type="button" className="link-button" onClick={onRevert}>
            Use calculated value
          </button>
        ) : (
          <button type="button" className="link-button" onClick={onOverride}>
            Override
          </button>
        )
      }
    >
      {overridden ? (
        <span className="unit-input">
          <input
            id={id}
            name={name}
            inputMode="decimal"
            autoComplete="off"
            value={overrideValue}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(e) => onOverrideValueChange(e.target.value)}
          />
          <span className="unit-input__unit">{unit}</span>
        </span>
      ) : (
        <output className="calculated-value" aria-label={`${label}, calculated`}>
          <strong>{value}</strong> <span className="muted">{unit}</span>
        </output>
      )}
    </FormField>
  );
}

/**
 * A date field that shows and accepts dates as 08 Dec 2026 (the ISO form is accepted too). The value
 * that is submitted (the hidden field `name`) and passed to `onValueChange` is the ISO date, or empty
 * when what was typed is not a date.
 */
export function DateField({
  label,
  name,
  defaultValue = '',
  onValueChange,
  error,
  readOnly = false,
  hint,
  labelExtra,
  inputClassName,
  wrapperClassName,
}: {
  label: string;
  name: string;
  /** Something next to the label (review mode's source chip). */
  labelExtra?: ReactNode;
  inputClassName?: string | undefined;
  wrapperClassName?: string | undefined;
  /** ISO date. */
  defaultValue?: string;
  onValueChange?: (iso: string) => void;
  error?: string | undefined;
  readOnly?: boolean;
  hint?: string;
}) {
  const id = useId();
  const [text, setText] = useState(formatDate(defaultValue));
  const [iso, setIso] = useState(defaultValue);
  const typedNonsense = text.trim() !== '' && iso === '';
  const shownError = error ?? (typedNonsense ? 'Enter a date such as 08 Dec 2026' : undefined);

  function change(next: string) {
    setText(next);
    const parsed = parseDisplayDate(next) ?? '';
    setIso(parsed);
    onValueChange?.(parsed);
  }

  return (
    <FormField
      label={label}
      htmlFor={id}
      error={shownError}
      errorId={`${id}-error`}
      action={labelExtra}
      className={wrapperClassName}
    >
      <input
        id={id}
        className={inputClassName}
        type="text"
        autoComplete="off"
        value={text}
        readOnly={readOnly}
        placeholder="08 Dec 2026"
        aria-invalid={shownError ? true : undefined}
        aria-describedby={shownError ? `${id}-error` : hint ? `${id}-hint` : undefined}
        onChange={(e) => change(e.target.value)}
        onBlur={() => {
          if (iso) setText(formatDate(iso));
        }}
      />
      <input type="hidden" name={name} value={iso} />
      {hint && (
        <p className="muted form-field__hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </FormField>
  );
}
