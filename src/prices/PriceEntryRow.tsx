import { useId, useState } from 'react';
import { formatDate, parseDisplayDate } from '../ui/format';
import type { PricePage } from './types';

interface Props {
  entry: PricePage['entry'];
  unitLabel: string;
  errors?: Partial<Record<string, string>>;
  saving?: boolean;
  /** The id of the `<form>` the row's inputs belong to (a form cannot sit inside a table row). */
  formId: string;
}

/**
 * A date typed as 08 Dec 2026 (ISO is accepted too) in a table row. What is sent in the hidden field
 * `name` is the ISO date, or empty when the text is not a date.
 */
function RowDateInput({
  formId,
  name,
  label,
  defaultValue,
  invalid,
  describedBy,
}: {
  formId: string;
  name: string;
  label: string;
  /** ISO date. */
  defaultValue: string;
  invalid: boolean;
  describedBy: string | undefined;
}) {
  const [text, setText] = useState(formatDate(defaultValue));
  const iso = parseDisplayDate(text) ?? '';
  const notADate = text.trim() !== '' && iso === '';
  return (
    <>
      <input
        form={formId}
        type="text"
        className="mp-input mp-input--date"
        aria-label={label}
        autoComplete="off"
        placeholder="DD Mon YYYY"
        value={text}
        aria-invalid={invalid || notADate ? true : undefined}
        aria-describedby={describedBy}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (iso) setText(formatDate(iso));
        }}
      />
      <input form={formId} type="hidden" name={name} value={iso} />
    </>
  );
}

/**
 * The first row of the price table: the price for the next open date of the reference's calendar.
 * Its inputs belong to the form `formId`, rendered next to the table. The dates are typed and shown as
 * 08 Dec 2026; the posting date starts on today.
 */
export function PriceEntryRow({ entry, unitLabel, errors = {}, saving = false, formId }: Props) {
  const id = useId();
  if (entry.nextDate === null) {
    return (
      <tr className="mp-entry">
        <td colSpan={5} className="muted">
          This reference has no publication days. Set its calendar in Settings &gt; Calendars to
          enter prices.
        </td>
      </tr>
    );
  }
  const messages = Object.values(errors).filter(Boolean);
  const describedBy = messages.length ? `${id}-errors` : undefined;
  return (
    <>
      <tr className="mp-entry">
        <td>
          <RowDateInput
            formId={formId}
            name="date"
            label="Date of the new price"
            defaultValue={entry.nextDate}
            invalid={Boolean(errors.date)}
            describedBy={describedBy}
          />
        </td>
        <td className="mp-num">
          <input
            form={formId}
            type="text"
            inputMode="decimal"
            name="value"
            className="mp-input mp-input--price"
            aria-label={`New price (${unitLabel})`}
            placeholder="0.0000"
            required
            autoComplete="off"
            aria-invalid={errors.value ? true : undefined}
            aria-describedby={describedBy}
          />
        </td>
        <td />
        <td>
          <RowDateInput
            formId={formId}
            name="postingDate"
            label="Posting date"
            defaultValue={entry.today}
            invalid={Boolean(errors.postingDate)}
            describedBy={describedBy}
          />
        </td>
        <td>
          <button
            form={formId}
            type="submit"
            className="mp-btn mp-btn--primary mp-add"
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Add price'}
          </button>
        </td>
      </tr>
      {messages.length > 0 ? (
        <tr className="mp-entry mp-entry--errors">
          <td colSpan={5} id={`${id}-errors`} role="alert" className="field__error">
            {messages.join(' ')}
          </td>
        </tr>
      ) : null}
    </>
  );
}
