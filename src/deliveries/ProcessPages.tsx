import { useId } from 'react';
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
}: {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  error?: string | undefined;
  defaultValue?: string;
  /** Called with the chosen value (for a select that narrows another one). */
  onChange?: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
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
