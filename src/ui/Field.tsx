import { useId, type ReactNode } from 'react';

interface FieldProps {
  label: string;
  name: string;
  defaultValue?: string | null;
  error?: string;
  required?: boolean;
  type?: string;
  placeholder?: string;
  /** Something next to the label (review mode's source chip). */
  labelExtra?: ReactNode;
  /** Extra class names of the input and of the wrapper. */
  inputClassName?: string | undefined;
  wrapperClassName?: string | undefined;
}

export function Field({
  label,
  name,
  defaultValue,
  error,
  required,
  type = 'text',
  placeholder,
  labelExtra,
  inputClassName,
  wrapperClassName,
}: FieldProps) {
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
      <input
        id={id}
        className={inputClassName}
        name={name}
        type={type}
        defaultValue={defaultValue ?? ''}
        required={required}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error && (
        <p className="field__error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}
