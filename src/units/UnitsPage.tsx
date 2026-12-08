import { Lock } from 'lucide-react';
import { useState } from 'react';
import { Form } from 'react-router';
import { Field } from '../ui/Field';
import { PageHeader } from '../ui/PageHeader';
import { Converter } from './Converter';
import type { RoundingRules } from './decimal';
import { DEFAULT_ROUNDING } from './decimal';
import { meansText, roundingExamples } from './examples';
import { defaultUnitRows, tieLabels, type UnitChange, type UnitRow } from './inputs';
import type { UnitSettings } from './units';

export interface UnitsSettingsView {
  units: UnitRow[];
  rounding: RoundingRules;
}

export const defaultUnitsView: UnitsSettingsView = {
  units: defaultUnitRows,
  rounding: DEFAULT_ROUNDING,
};

type Errors = Partial<Record<string, string>>;

const who = (c: { userName: string | null; userEmail: string | null }) =>
  c.userName ?? c.userEmail ?? 'Unknown user';

/** One line of Recent changes: what changed, from what to what. */
export function describeUnitChange(change: UnitChange): string {
  const d = change.details ?? {};
  if (change.action === 'unit.factor_changed') {
    return `${String(d.code)} factor: ${String(d.oldFactor)} → ${String(d.newFactor)} per kg`;
  }
  if (change.action === 'unit.added') {
    return `Unit added: ${String(d.code)} (${String(d.name)}), ${String(d.newFactor)} per kg`;
  }
  if (change.action === 'parameter.changed') {
    const label: Record<string, string> = {
      value_decimals: 'Value decimals',
      quantity_decimals: 'Quantity decimals',
      rounding_tie: 'Tie rule',
    };
    return `${label[String(change.objectId)] ?? String(change.objectId)}: ${String(d.oldValue)} → ${String(d.newValue)}`;
  }
  return change.action;
}

function ConversionsTable({
  units,
  isAdmin,
  errors,
}: {
  units: UnitRow[];
  isAdmin: boolean;
  errors: Errors;
}) {
  const [factors, setFactors] = useState<Record<string, string>>(
    Object.fromEntries(units.map((u) => [u.code, u.factor]))
  );
  const table = (
    <table className="units-table">
      <thead>
        <tr>
          <th>Unit</th>
          <th>Name</th>
          <th>Per 1 kg</th>
          <th>Means</th>
        </tr>
      </thead>
      <tbody>
        {units.map((u) => {
          const factor = factors[u.code] ?? u.factor;
          return (
            <tr key={u.code}>
              <td>{u.code}</td>
              <td>{u.name}</td>
              <td>
                {isAdmin && !u.base ? (
                  <div className="field units-table__factor">
                    <input
                      name={`factor.${u.code}`}
                      aria-label={`${u.code} per 1 kg`}
                      inputMode="decimal"
                      value={factor}
                      onChange={(e) => setFactors({ ...factors, [u.code]: e.target.value })}
                      aria-invalid={errors[u.code] ? true : undefined}
                    />
                    {errors[u.code] && <p className="field__error">{errors[u.code]}</p>}
                  </div>
                ) : (
                  u.factor
                )}
              </td>
              <td>
                {u.base ? (
                  <span className="muted">
                    Base unit <Lock aria-hidden="true" size={12} />
                  </span>
                ) : (
                  (meansText({ code: u.code, factor }) ?? '–')
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  if (!isAdmin) return table;
  return (
    <Form method="post">
      <input type="hidden" name="intent" value="save-conversions" />
      {table}
      <div className="form-actions">
        <button type="submit" className="button button--primary">
          Save conversions
        </button>
      </div>
    </Form>
  );
}

function RoundingEditor({ rounding, errors }: { rounding: RoundingRules; errors: Errors }) {
  const [valueDecimals, setValueDecimals] = useState(String(rounding.valueDecimals));
  const [quantityDecimals, setQuantityDecimals] = useState(String(rounding.quantityDecimals));
  const [tie, setTie] = useState(rounding.tie);
  const live: RoundingRules = {
    valueDecimals: /^[0-8]$/.test(valueDecimals) ? Number(valueDecimals) : rounding.valueDecimals,
    quantityDecimals: /^[0-8]$/.test(quantityDecimals)
      ? Number(quantityDecimals)
      : rounding.quantityDecimals,
    tie,
  };
  const examples = roundingExamples(live);
  return (
    <Form method="post" className="rounding-rules">
      <input type="hidden" name="intent" value="save-rounding" />
      <div className="field">
        <label htmlFor="value-decimals">Decimals for values</label>
        <input
          id="value-decimals"
          name="valueDecimals"
          inputMode="numeric"
          value={valueDecimals}
          onChange={(e) => setValueDecimals(e.target.value)}
          aria-invalid={errors.valueDecimals ? true : undefined}
        />
        {errors.valueDecimals && <p className="field__error">{errors.valueDecimals}</p>}
        <p className="muted" data-testid="value-example">
          {examples.value}
        </p>
      </div>
      <div className="field">
        <label htmlFor="quantity-decimals">Decimals for quantities</label>
        <input
          id="quantity-decimals"
          name="quantityDecimals"
          inputMode="numeric"
          value={quantityDecimals}
          onChange={(e) => setQuantityDecimals(e.target.value)}
          aria-invalid={errors.quantityDecimals ? true : undefined}
        />
        {errors.quantityDecimals && <p className="field__error">{errors.quantityDecimals}</p>}
        <p className="muted" data-testid="quantity-example">
          {examples.quantity}
        </p>
      </div>
      <div className="field">
        <label htmlFor="tie-rule">Ties</label>
        <select
          id="tie-rule"
          name="tie"
          value={tie}
          onChange={(e) => setTie(e.target.value as RoundingRules['tie'])}
        >
          {(Object.keys(tieLabels) as RoundingRules['tie'][]).map((t) => (
            <option key={t} value={t}>
              {tieLabels[t]}
            </option>
          ))}
        </select>
        {errors.tie && <p className="field__error">{errors.tie}</p>}
        <p className="muted" data-testid="tie-example">
          {examples.ties.join(' · ')}
        </p>
      </div>
      <div className="form-actions">
        <button type="submit" className="button button--primary">
          Save rules
        </button>
      </div>
    </Form>
  );
}

function AddUnit({ errors }: { errors: Errors }) {
  return (
    <Form method="post" className="add-unit" key={errors.code ?? 'ok'}>
      <input type="hidden" name="intent" value="add-unit" />
      <h3>Add unit</h3>
      <div className="add-unit__row">
        <Field label="Code" name="code" placeholder="st" error={errors.code} required />
        <Field label="Name" name="name" placeholder="Stone" error={errors.name} required />
        <Field
          label="Per 1 kg"
          name="factor"
          placeholder="0.157473"
          error={errors.factor}
          required
        />
        <button type="submit" className="button">
          Add unit
        </button>
      </div>
    </Form>
  );
}

/** Settings > Units of measure: editable conversions and rounding rules (admins), else read-only. */
export function UnitsPage({
  view = defaultUnitsView,
  isAdmin = false,
  changes = [],
  errors = {},
}: {
  view?: UnitsSettingsView;
  isAdmin?: boolean;
  changes?: UnitChange[];
  errors?: Errors;
}) {
  const settings: UnitSettings = {
    table: Object.fromEntries(view.units.map((u) => [u.code, u.factor])),
    rounding: view.rounding,
  };
  const { rounding } = view;
  // Re-key on the saved values so the inputs follow what the server stored.
  const stamp = JSON.stringify(view);
  return (
    <>
      <PageHeader eyebrow="Settings" title="Units of measure">
        How quantities are converted to kg and how calculations are rounded. Every calculation reads
        these settings when it runs.
      </PageHeader>
      <section className="panel-card" aria-label="Conversions">
        <h2>Conversions</h2>
        <ConversionsTable key={stamp} units={view.units} isAdmin={isAdmin} errors={errors} />
        {isAdmin && <AddUnit key={stamp} errors={errors} />}
        {!isAdmin && <p className="muted">Only admins change the conversions.</p>}
      </section>
      <section className="panel-card" aria-label="Rounding rules">
        <h2>Rounding rules</h2>
        {isAdmin ? (
          <RoundingEditor key={stamp} rounding={rounding} errors={errors} />
        ) : (
          <ul>
            <li>
              Values are rounded to {rounding.valueDecimals} decimals, and quantities to{' '}
              {rounding.quantityDecimals} decimals.
            </li>
            <li>Ties: {tieLabels[rounding.tie].toLowerCase()}.</li>
          </ul>
        )}
        <ul className="muted">
          <li>
            Rounding happens only at the end of a calculation. Steps in between keep every digit.
          </li>
        </ul>
      </section>
      <section className="panel-card" aria-label="Recent changes">
        <h2>Recent changes</h2>
        {changes.length === 0 ? (
          <p className="muted">No changes yet.</p>
        ) : (
          <ul className="units-changes">
            {changes.map((c) => (
              <li key={c.id}>
                {describeUnitChange(c)}
                <span className="muted">
                  {' '}
                  · {who(c)} · {c.at.slice(0, 16).replace('T', ' ')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Converter key={stamp} settings={settings} codes={view.units.map((u) => u.code)} />
    </>
  );
}
