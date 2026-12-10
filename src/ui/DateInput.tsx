import { useState } from 'react';
import { formatDate, parseDisplayDate } from './format';

export const DATE_HINT = 'Enter a date such as 08 Dec 2026';

/**
 * The one date input of the app: shows and accepts dates as 08 Dec 2026 (three-letter month, so a
 * day and a month are never confused; the ISO form 2026-12-08 is accepted too). What is submitted is
 * the hidden field `name` holding the ISO date, or empty when what was typed is not a date, so a
 * form posts exactly what a native date input posted. Never use a native date input (type date): browsers show
 * it in the computer's locale form (12/08/2026 or 08/12/2026).
 */
export function DateInput({
  id,
  name,
  defaultValue,
  required,
  className,
  describedBy,
  invalid,
  max,
  onValueChange,
}: {
  id: string;
  name: string;
  /** ISO date (YYYY-MM-DD). */
  defaultValue?: string | null | undefined;
  required?: boolean | undefined;
  className?: string | undefined;
  /** The id of an error or hint the input is described by. */
  describedBy?: string | undefined;
  invalid?: boolean | undefined;
  /** Latest ISO date allowed (as a native input's `max`); a later date shows a message. */
  max?: string | undefined;
  onValueChange?: (iso: string) => void;
}) {
  const [text, setText] = useState(formatDate(defaultValue ?? ''));
  const [iso, setIso] = useState(defaultValue ?? '');
  const typedNonsense = text.trim() !== '' && iso === '';
  const tooLate = Boolean(max && iso && iso > max);
  const message = typedNonsense
    ? DATE_HINT
    : tooLate
      ? `Enter ${formatDate(max)} or earlier`
      : null;
  const hintId = `${id}-date-hint`;

  function change(next: string) {
    setText(next);
    const parsed = parseDisplayDate(next) ?? '';
    setIso(parsed);
    onValueChange?.(parsed);
  }

  return (
    <>
      <input
        id={id}
        data-field={name}
        type="text"
        inputMode="text"
        autoComplete="off"
        className={className}
        value={text}
        required={required}
        placeholder="08 Dec 2026"
        aria-invalid={invalid || message ? true : undefined}
        aria-describedby={message ? hintId : describedBy}
        onChange={(e) => change(e.target.value)}
        onBlur={() => {
          if (iso) setText(formatDate(iso));
        }}
      />
      <input type="hidden" name={name} value={iso} />
      {message && (
        <p className="field__error" id={hintId}>
          {message}
        </p>
      )}
    </>
  );
}
