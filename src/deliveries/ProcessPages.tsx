import { useId, type ReactNode } from 'react';
import { useActionData, useOutletContext } from 'react-router';
import type { SessionInfo } from '../navigation/session';

type Errors = Partial<Record<string, string>>;

export function useErrors(): Errors {
  const result = useActionData<{ errors?: Errors } | undefined>();
  return result?.errors ?? {};
}

export function Select({
  label,
  name,
  options,
  error,
  defaultValue,
  onChange,
  labelExtra,
  inputClassName,
  wrapperClassName,
}: {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  error?: string | undefined;
  defaultValue?: string;
  /** Called with the chosen value (for a select that narrows another one). */
  onChange?: (value: string) => void;
  /** Something next to the label (review mode's source chip). */
  labelExtra?: ReactNode;
  inputClassName?: string | undefined;
  wrapperClassName?: string | undefined;
}) {
  const id = useId();
  return (
    <div className={wrapperClassName ? `field ${wrapperClassName}` : 'field'}>
      {labelExtra ? (
        <div className="form-field__label">
          <label htmlFor={id}>{label}</label>
          {labelExtra}
        </div>
      ) : (
        <label htmlFor={id}>{label}</label>
      )}
      <select
        id={id}
        className={inputClassName}
        name={name}
        defaultValue={defaultValue ?? ''}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <option value="">Choose…</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {error && (
        <p className="field__error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

export function useTestMode(): boolean {
  return useOutletContext<SessionInfo | undefined>()?.testMode ?? false;
}
