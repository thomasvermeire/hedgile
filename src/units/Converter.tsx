import { useState } from 'react';
import { formatDecimal } from './format';
import {
  settingsConversionInput,
  convertTextWith,
  defaultUnitSettings,
  type UnitSettings,
} from './units';

/** The converter at the bottom of Units of measure; it uses the saved settings. */
export function Converter({
  settings = defaultUnitSettings,
  codes = Object.keys(settings.table),
}: {
  settings?: UnitSettings;
  codes?: string[];
}) {
  const [quantity, setQuantity] = useState('49888.97413');
  const [from, setFrom] = useState('lb');
  const [to, setTo] = useState('kg');
  const parsed = settingsConversionInput.safeParse({ quantity, from, to });
  let result: string | null = null;
  if (parsed.success && from in settings.table && to in settings.table) {
    result = formatDecimal(convertTextWith(parsed.data, settings), { trimZeros: true });
  }

  return (
    <form className="panel-form units-converter" onSubmit={(e) => e.preventDefault()}>
      <h2>Converter</h2>
      <div className="field">
        <label htmlFor="units-quantity">Quantity</label>
        <input
          id="units-quantity"
          inputMode="decimal"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          aria-invalid={parsed.success ? undefined : true}
        />
        {!parsed.success && (
          <p className="field__error">{parsed.error.issues[0]?.message ?? 'Invalid input'}</p>
        )}
      </div>
      <div className="field">
        <label htmlFor="units-from">From</label>
        <select id="units-from" value={from} onChange={(e) => setFrom(e.target.value)}>
          {codes.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="units-to">To</label>
        <select id="units-to" value={to} onChange={(e) => setTo(e.target.value)}>
          {codes.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </div>
      <p className="units-result" aria-live="polite">
        {result !== null ? (
          <>
            <strong data-testid="units-result">{result}</strong> {to}
          </>
        ) : (
          '–'
        )}
      </p>
    </form>
  );
}
