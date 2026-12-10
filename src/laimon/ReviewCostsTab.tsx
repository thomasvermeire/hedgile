import { useId, useState, type ReactNode } from 'react';
import { Field } from '../ui/Field';
import type { ChargeDraftLine } from './contract-draft';
import {
  amountOf,
  chargeSentence,
  chargeTotals,
  effectLabels,
  effectOf,
  signedCost,
  totalText,
  type ChargeEffect,
} from './charge-sentence';
import { allEmpty } from './review-lines';
import { ReviewCard, ReviewLine, ReviewRow, useKeyedRows, type ReviewEnv } from './ReviewLine';

/** The inputs of one charge row: the person types an effect and a size, the form posts the signed cost. */
function ChargeEdit({
  values,
  nameOf,
  error,
}: {
  values: Record<string, string>;
  nameOf: (field: string) => string;
  error: (field: string) => string | undefined;
}) {
  const effectId = useId();
  const amountId = useId();
  const [effect, setEffect] = useState<ChargeEffect>(effectOf(values.unitCost) || 'deduct');
  const [size, setSize] = useState(amountOf(values.unitCost));
  const [currency, setCurrency] = useState(values.currency ?? '');
  const [basis, setBasis] = useState(values.unitBasis ?? '');
  const sentence = chargeSentence({ effect, amount: size, currency, basis });
  return (
    <>
      <Field
        label="Charge"
        name={nameOf('name')}
        defaultValue={values.name}
        error={error('name')}
      />
      <div className="field">
        <label htmlFor={effectId}>Effect</label>
        <select
          id={effectId}
          value={effect}
          onChange={(e) => setEffect(e.target.value === 'add' ? 'add' : 'deduct')}
        >
          <option value="deduct">{effectLabels.deduct}</option>
          <option value="add">{effectLabels.add}</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor={amountId}>Amount</label>
        <input
          id={amountId}
          value={size}
          aria-invalid={error('unitCost') ? true : undefined}
          onChange={(e) => setSize(e.target.value)}
        />
        {error('unitCost') && <p className="field__error">{error('unitCost')}</p>}
      </div>
      <input type="hidden" name={nameOf('unitCost')} value={signedCost(effect, size)} />
      <div className="field">
        <label htmlFor={`${amountId}-currency`}>Currency</label>
        <input
          id={`${amountId}-currency`}
          name={nameOf('currency')}
          value={currency}
          aria-invalid={error('currency') ? true : undefined}
          onChange={(e) => setCurrency(e.target.value)}
        />
        {error('currency') && <p className="field__error">{error('currency')}</p>}
      </div>
      <div className="field">
        <label htmlFor={`${amountId}-basis`}>Basis</label>
        <input
          id={`${amountId}-basis`}
          name={nameOf('unitBasis')}
          value={basis}
          placeholder="WMT, DMT or lb Ni"
          aria-invalid={error('unitBasis') ? true : undefined}
          onChange={(e) => setBasis(e.target.value)}
        />
        {error('unitBasis') && <p className="field__error">{error('unitBasis')}</p>}
      </div>
      <p className="rv-reads">
        Reads as: <strong>{sentence || 'enter an amount'}</strong>
      </p>
    </>
  );
}

/** A cost line (fixed costs, freight): the amount with the contract currency, or Not set. */
function costText(value: string, currency: string): string {
  const text = value.trim();
  return text ? [text, currency].filter(Boolean).join(' ') : '';
}

/**
 * The Non-metal pricing conditions section of the Pricing conditions tab: the charges table (effect,
 * amount, currency, basis) with the total deductions per basis, and fixed costs, freight reimbursement
 * and its cap as read-only lines with a pencil. Row and input names are the ones the confirm form
 * always had, so the confirm body is unchanged.
 */
export function NonMetalSection({
  env,
  charges,
  currency,
  starts,
  chargesPill,
  costsPill,
}: {
  env: ReviewEnv;
  charges: readonly ChargeDraftLine[];
  /** The contract currency, for the cost lines and a new charge. */
  currency: string;
  /** What the cost lines start with. */
  starts: Record<string, string>;
  chargesPill: ReactNode;
  costsPill: ReactNode;
}) {
  const rows = useKeyedRows<ChargeDraftLine>(charges);
  const start = (name: string) => starts[name] ?? '';
  const [live, setLive] = useState<Record<number, ChargeDraftLine>>({});
  const current = (key: number, line: ChargeDraftLine) => live[key] ?? line;
  const totals = chargeTotals(rows.rows.map(({ key, line }) => current(key, line)));
  const costValues = (name: string) => ({ [name]: start(name) });
  const costLine = (name: string, label: string) => (
    <ReviewLine
      label={label}
      names={{ [name]: name }}
      initial={costValues(name)}
      openAtStart={false}
      errorKeys={[name]}
      display={(v) => costText(v[name] ?? '', currency)}
      edit={(v) => (
        <Field label={label} name={name} defaultValue={v[name]} error={env.error(name)} />
      )}
    />
  );
  return (
    <section className="rv-section" aria-label="Non-metal pricing conditions">
      <h2 className="rv-section__title">Non-metal pricing conditions</h2>
      <p className="muted">
        Charges are per unit of their basis and taken off the value (or added to it); costs are
        amounts for the whole contract.
      </p>
      <ReviewCard
        title="Charges"
        subtitle="Per unit of the basis (WMT, DMT or lb of a payable metal)."
        pill={chargesPill}
      >
        {env.error('charges') && (
          <p className="field__error" role="alert">
            {env.error('charges')}
          </p>
        )}
        {rows.rows.length > 0 ? (
          <table className="rv-table">
            <thead>
              <tr>
                <th scope="col">Charge</th>
                <th scope="col">Effect</th>
                <th scope="col">Amount</th>
                <th scope="col">Currency</th>
                <th scope="col">Basis</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.rows.map(({ key, line, fresh }, n) => {
                const label = line.name || `charge ${n + 1}`;
                return (
                  <ReviewRow
                    key={key}
                    prefix="charge"
                    index={n}
                    fields={['name', 'unitCost', 'unitBasis', 'currency']}
                    initial={{ ...line }}
                    fresh={fresh}
                    openAtStart={allEmpty({ name: line.name, unitCost: line.unitCost })}
                    errorKeys={[
                      `charges.${n}.name`,
                      `charges.${n}.unitCost`,
                      `charges.${n}.unitBasis`,
                      `charges.${n}.currency`,
                    ]}
                    label={label}
                    columns={6}
                    cells={(v) => {
                      const effect = effectOf(v.unitCost);
                      return [
                        v.name,
                        effect ? effectLabels[effect] : '—',
                        amountOf(v.unitCost) || '—',
                        v.currency || '—',
                        v.unitBasis || '—',
                      ];
                    }}
                    edit={(v, nameOf) => (
                      <ChargeEdit
                        values={v}
                        nameOf={nameOf}
                        error={(f) => env.error(`charges.${n}.${f}`)}
                      />
                    )}
                    onRemove={() => rows.remove(key)}
                    onSaved={(v) =>
                      setLive((prev) => ({
                        ...prev,
                        [key]: {
                          name: v.name ?? '',
                          unitCost: v.unitCost ?? '',
                          unitBasis: v.unitBasis ?? '',
                          currency: v.currency ?? '',
                        },
                      }))
                    }
                  />
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="muted rv-empty">No charges.</p>
        )}
        {totals.length > 0 && (
          <ul className="rv-totals" aria-label="Total deductions per basis">
            {totals.map((t) => (
              <li key={`${t.basis}|${t.currency}`}>{totalText(t)}</li>
            ))}
          </ul>
        )}
        <div className="rv-card__add">
          <button
            type="button"
            className="button"
            onClick={() =>
              rows.add({ name: '', unitCost: '', unitBasis: 'WMT', currency: currency })
            }
          >
            + Add charge
          </button>
        </div>
      </ReviewCard>

      <ReviewCard
        title="Fixed costs and freight"
        subtitle="Amounts for the whole contract, in the contract currency."
        pill={costsPill}
      >
        {costLine('fixedCosts', 'Fixed costs')}
        {costLine('freightReimbursement', 'Freight reimbursement')}
        {costLine('freightReimbursementCap', 'Freight reimbursement cap')}
      </ReviewCard>
    </section>
  );
}
