import { useId } from 'react';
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
 * The first row of the price table: the price for the next open date of the reference's calendar.
 * Its inputs belong to the form `formId`, rendered next to the table.
 */
export function PriceEntryRow({ entry, unitLabel, errors = {}, saving = false, formId }: Props) {
  const id = useId();
  if (entry.nextDate === null) {
    return (
      <tr className="price-entry">
        <td colSpan={4} className="muted">
          This reference has no publication days. Set its calendar in Settings &gt; Calendars to
          enter prices.
        </td>
      </tr>
    );
  }
  const messages = Object.values(errors).filter(Boolean);
  return (
    <>
      <tr className="price-entry">
        <td>
          <input
            form={formId}
            type="date"
            name="date"
            aria-label="Date of the new price"
            defaultValue={entry.nextDate}
            max={entry.testMode ? undefined : entry.today}
            required
            aria-invalid={errors.date ? true : undefined}
            aria-describedby={messages.length ? `${id}-errors` : undefined}
          />
        </td>
        <td className="num">
          <input
            form={formId}
            type="text"
            inputMode="decimal"
            name="value"
            aria-label={`New price (${unitLabel})`}
            placeholder={unitLabel}
            required
            autoComplete="off"
            aria-invalid={errors.value ? true : undefined}
            aria-describedby={messages.length ? `${id}-errors` : undefined}
          />
        </td>
        <td>
          <input
            form={formId}
            type="date"
            name="postingDate"
            aria-label="Posting date"
            defaultValue={entry.today}
            max={entry.testMode ? undefined : entry.today}
            required
            aria-invalid={errors.postingDate ? true : undefined}
            aria-describedby={messages.length ? `${id}-errors` : undefined}
          />
        </td>
        <td>
          <button
            form={formId}
            type="submit"
            className="button button--primary button--small"
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Add price'}
          </button>
        </td>
      </tr>
      {messages.length > 0 ? (
        <tr className="price-entry price-entry--errors">
          <td colSpan={4} id={`${id}-errors`} role="alert" className="field__error">
            {messages.join(' ')}
          </td>
        </tr>
      ) : null}
    </>
  );
}
