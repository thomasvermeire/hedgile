import { useId, useState } from 'react';
import { Form, Link } from 'react-router';
import { elements, findElement } from './elements';
import { PeriodicTable } from './PeriodicTable';

/** "Nickel", "Nickel and Cobalt", "Nickel, Cobalt and Copper". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const metalName = (symbol: string) => findElement(symbol)?.name ?? symbol;

/**
 * The Books metal picker, a pop-up with two steps. Step 1 selects metals (a click only toggles the
 * selection, nothing is saved); step 2 asks the admin to confirm, and only "Confirm activation"
 * posts the chosen symbols. Cancel goes back to the Books page without changes.
 */
export function MetalPicker({
  activeSymbols,
  organisationName,
  baseCurrency,
  closeTo,
  busy = false,
  error,
}: {
  activeSymbols: readonly string[];
  organisationName: string;
  baseCurrency: string;
  closeTo: string;
  busy?: boolean;
  error?: string | undefined;
}) {
  const titleId = useId();
  const [step, setStep] = useState<'select' | 'confirm'>('select');
  const [selected, setSelected] = useState<string[]>([]);
  const [understood, setUnderstood] = useState(false);
  // Selected symbols in table order, so the names read the same every time.
  const ordered = elements.filter((e) => selected.includes(e.symbol)).map((e) => e.symbol);
  const names = ordered.map(metalName);
  const toggle = (symbol: string) =>
    setSelected((s) => (s.includes(symbol) ? s.filter((x) => x !== symbol) : [...s, symbol]));

  return (
    <div className="modal-backdrop">
      <Form
        method="post"
        className="modal metal-picker"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <input type="hidden" name="intent" value="activate-many" />
        <h2 id={titleId}>Choose metals for the books</h2>
        <p className="muted">
          Select the metals Hedgile keeps books for. Nothing is saved until you confirm.
        </p>
        <ul className="legend" aria-label="Legend">
          <li>
            <span className="legend__swatch legend__swatch--active" /> Active
          </li>
          <li>
            <span className="legend__swatch legend__swatch--available" /> Can be activated
          </li>
          <li>
            <span className="legend__swatch legend__swatch--selected" /> Selected
          </li>
          <li>
            <span className="legend__swatch legend__swatch--nonmetal" /> Not a metal
          </li>
        </ul>
        <PeriodicTable
          activeSymbols={activeSymbols}
          selected={selected}
          onToggle={toggle}
          disabled={busy || step === 'confirm'}
        />
        {error && (
          <p className="field__error" role="alert">
            {error}
          </p>
        )}

        {step === 'select' ? (
          <footer className="modal__footer">
            <p className="modal__step">Step 1 of 2 · Select</p>
            <p className="muted modal__selection">
              {names.length === 0 ? 'No metal selected yet.' : `Selected: ${names.join(', ')}`}
            </p>
            <div className="form-actions">
              <Link to={closeTo} className="button">
                Cancel
              </Link>
              <button
                type="button"
                className="button button--primary"
                disabled={selected.length === 0}
                onClick={() => setStep('confirm')}
              >
                Next: review
              </button>
            </div>
          </footer>
        ) : (
          <footer className="modal__footer">
            <p className="modal__step">Step 2 of 2 · Confirm</p>
            <section className="confirm-panel" aria-label="Confirm activation">
              <h3>
                Add {joinNames(names)} to the books of {organisationName}?
              </h3>
              <ul>
                <li>Active from today, open-ended.</li>
                <li>
                  Base unit kg and base currency {baseCurrency}; both can be edited on the metal
                  card.
                </li>
                <li>
                  The metal then appears in Market Data, contracts, the Metal Report and valuation
                  runs.
                </li>
                <li>A started period can&apos;t be undone, only ended.</li>
              </ul>
              <label className="confirm-panel__understand">
                <input
                  type="checkbox"
                  checked={understood}
                  onChange={(e) => setUnderstood(e.target.checked)}
                />
                I understand these consequences
              </label>
            </section>
            {ordered.map((symbol) => (
              <input key={symbol} type="hidden" name="symbol" value={symbol} />
            ))}
            <div className="form-actions">
              <button
                type="button"
                className="button"
                onClick={() => {
                  setStep('select');
                  setUnderstood(false);
                }}
              >
                Back
              </button>
              <button
                type="submit"
                className="button button--primary"
                disabled={!understood || busy}
              >
                Confirm activation
              </button>
            </div>
          </footer>
        )}
      </Form>
    </div>
  );
}
