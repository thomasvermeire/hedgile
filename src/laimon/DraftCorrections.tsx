import { useState } from 'react';
import type { DraftFields } from './kinds';

interface Props {
  draftId: string;
  fields: DraftFields;
  fieldLabels: Record<string, string>;
  disabled?: boolean;
  onSaved: () => void;
}

/**
 * Correct one value of the draft by hand. The value is saved on the draft and marked as edited, so a later
 * reading of the document never overwrites it unless the person accepts the new value.
 */
export function DraftCorrections({ draftId, fields, fieldLabels, disabled, onSaved }: Props) {
  const names = Object.keys(fieldLabels);
  const [name, setName] = useState(names[0] ?? '');
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (names.length === 0) return null;
  const shown = value ?? fields[name]?.value ?? '';

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/laimon/drafts/${encodeURIComponent(draftId)}/fields`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: { [name]: shown } }),
      });
      if (!res.ok) {
        setError('The value could not be saved');
        return;
      }
      setValue(null);
      onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel-form corrections" aria-label="Correct a value">
      <h2>Correct a value</h2>
      <p className="muted">
        A value you correct here is kept when the document is read again, unless you accept the new
        one.
      </p>
      <label>
        Field
        <select
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setValue(null);
          }}
        >
          {names.map((n) => (
            <option key={n} value={n}>
              {fieldLabels[n]}
              {fields[n]?.edited ? ' (edited)' : ''}
            </option>
          ))}
        </select>
      </label>
      <label>
        Value
        <input value={shown} onChange={(e) => setValue(e.target.value)} />
      </label>
      <button
        type="button"
        className="button"
        disabled={disabled || busy}
        onClick={() => void save()}
      >
        Save correction
      </button>
      {error && <p className="field__error">{error}</p>}
    </section>
  );
}
