import { useId, useState, type ReactNode } from 'react';
import {
  chargeBases,
  chargeBasisLabels,
  chargeBasisText,
  chargeDirectionLabels,
  chargeDirections,
  type ChargeBasis,
  type ChargeDirection,
} from '../contracts/charges';
import { currencyOptions } from '../currencies/currencies';
import { Select } from '../deliveries/ProcessPages';
import { otherConditionField } from '../contracts/other-conditions';
import { sentIndex } from '../contracts/form-view';
import { Field } from '../ui/Field';
import { ProvenanceValue } from '../ui/ProvenanceValue';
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
import { PenaltiesCard } from './ReviewPenalties';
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

/** What a saved contract's charge row holds, as the contract form has always posted it. */
const CONTRACT_CHARGE_FIELDS = [
  'code',
  'direction',
  'amountPerWmt',
  'unitBasis',
  'element',
  'currency',
] as const;

/** The inputs of one saved charge: the basis decides whether the metal of a per-lb charge is asked. */
function ContractChargeEdit({
  values,
  nameOf,
  error,
}: {
  values: Record<string, string>;
  nameOf: (field: string) => string;
  error: (field: string) => string | undefined;
}) {
  const [basis, setBasis] = useState(values.unitBasis ?? 'wmt');
  return (
    <>
      <Field
        label="Charge"
        name={nameOf('code')}
        defaultValue={values.code}
        error={error('code')}
      />
      <Select
        label="Deduct or add"
        name={nameOf('direction')}
        defaultValue={values.direction ?? 'deduct'}
        error={error('direction')}
        options={chargeDirections.map((d) => ({ value: d, label: chargeDirectionLabels[d] }))}
      />
      <Field
        label="Unit cost"
        name={nameOf('amountPerWmt')}
        defaultValue={values.amountPerWmt}
        error={error('amountPerWmt')}
      />
      <Select
        label="Unit basis"
        name={nameOf('unitBasis')}
        defaultValue={basis}
        onChange={setBasis}
        error={error('unitBasis')}
        options={chargeBases.map((b) => ({ value: b, label: chargeBasisLabels[b] }))}
      />
      {basis === 'payable_lb' && (
        <Field
          label="Metal"
          name={nameOf('element')}
          defaultValue={values.element}
          error={error('element')}
        />
      )}
      <Select
        label="Currency"
        name={nameOf('currency')}
        defaultValue={values.currency ?? ''}
        error={error('currency')}
        options={currencyOptions.map((c) => ({ value: c.value, label: c.value }))}
      />
    </>
  );
}

/** The Charges card of a saved contract: its charges as rows (effect, amount, currency, basis). */
function ContractChargesCard({
  env,
  charges,
  currency,
}: {
  env: ReviewEnv;
  charges: readonly Record<string, string>[];
  currency: string;
}) {
  const rows = useKeyedRows<Record<string, string>>(charges);
  return (
    <ReviewCard
      title="Charges"
      subtitle="Per unit of the basis (WMT, DMT or lb of a payable metal)."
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
            {rows.rows.map(({ key, line, fresh }, n) => (
              <ReviewRow
                key={key}
                prefix="charge"
                index={n}
                fields={CONTRACT_CHARGE_FIELDS}
                initial={line}
                fresh={fresh}
                openAtStart={allEmpty({ code: line.code, amountPerWmt: line.amountPerWmt })}
                errorKeys={CONTRACT_CHARGE_FIELDS.map((f) => `charges.${n}.${f}`)}
                label={line.code || `charge ${n + 1}`}
                columns={6}
                normalise={(v) => (v.unitBasis === 'payable_lb' ? v : { ...v, element: '' })}
                cells={(v) => [
                  v.code,
                  effectLabels[v.direction === 'add' ? 'add' : 'deduct'],
                  v.amountPerWmt || '—',
                  v.currency || '—',
                  chargeBasisText({
                    unitBasis: (v.unitBasis || 'wmt') as ChargeBasis,
                    element: v.element ?? '',
                  }),
                ]}
                edit={(v, nameOf) => (
                  <ContractChargeEdit
                    values={v}
                    nameOf={nameOf}
                    error={(f) => env.error(`charges.${n}.${f}`)}
                  />
                )}
                onRemove={() => rows.remove(key)}
              />
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted rv-empty">No charges.</p>
      )}
      <div className="rv-card__add">
        <button
          type="button"
          className="button"
          onClick={() =>
            rows.add({
              code: '',
              direction: 'deduct' satisfies ChargeDirection,
              amountPerWmt: '',
              unitBasis: 'wmt' satisfies ChargeBasis,
              element: '',
              currency,
            })
          }
        >
          + Add charge
        </button>
      </div>
    </ReviewCard>
  );
}

/** What an other pricing condition row posts (`other.N.*`); `contractBody` reads the same names. */
const OTHER_CONDITION_FIELDS = ['description', 'direction', 'amount', 'currency'] as const;

/** The inputs of one other pricing condition: effect, amount, currency and description, no basis. */
function OtherConditionEdit({
  values,
  nameOf,
  error,
  onChange,
}: {
  values: Record<string, string>;
  nameOf: (field: string) => string;
  error: (field: string) => string | undefined;
  /** What is typed, as it is typed (the section works out which rows are sent from it). */
  onChange: (values: Record<string, string>) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState<Record<string, string>>(values);
  const change = (field: string, value: string) => {
    const next = { ...typed, [field]: value };
    setTyped(next);
    onChange(next);
  };
  const invalid = (field: string) => (error(field) ? true : undefined);
  const message = (field: string) => error(field) && <p className="field__error">{error(field)}</p>;
  return (
    <>
      <div className="field">
        <label htmlFor={`${id}-effect`}>Effect</label>
        <select
          id={`${id}-effect`}
          name={nameOf('direction')}
          value={typed.direction === 'add' ? 'add' : 'deduct'}
          aria-invalid={invalid('direction')}
          onChange={(e) => change('direction', e.target.value)}
        >
          <option value="deduct">{effectLabels.deduct}</option>
          <option value="add">{effectLabels.add}</option>
        </select>
        {message('direction')}
      </div>
      <div className="field">
        <label htmlFor={`${id}-amount`}>Amount</label>
        <input
          id={`${id}-amount`}
          name={nameOf('amount')}
          inputMode="decimal"
          value={typed.amount ?? ''}
          placeholder="e.g. 2500"
          aria-invalid={invalid('amount')}
          onChange={(e) => change('amount', e.target.value)}
        />
        {message('amount')}
      </div>
      <div className="field">
        <label htmlFor={`${id}-currency`}>Currency</label>
        <select
          id={`${id}-currency`}
          name={nameOf('currency')}
          value={typed.currency ?? ''}
          aria-invalid={invalid('currency')}
          onChange={(e) => change('currency', e.target.value)}
        >
          {currencyOptions.map((c) => (
            <option key={c.value} value={c.value}>
              {c.value}
            </option>
          ))}
        </select>
        {message('currency')}
      </div>
      <div className="field">
        <label htmlFor={`${id}-description`}>Description</label>
        <input
          id={`${id}-description`}
          name={nameOf('description')}
          value={typed.description ?? ''}
          placeholder="e.g. Insurance"
          aria-invalid={invalid('description')}
          onChange={(e) => change('description', e.target.value)}
        />
        {message('description')}
      </div>
    </>
  );
}

/** A row is sent once it has a description or an amount (effect and currency are never empty). */
const otherRowBlank = (v: Record<string, string>) => !v.description?.trim() && !v.amount?.trim();

/**
 * The other pricing conditions of a contract (lump sums for the whole contract, no basis) as a table
 * under the fixed cost lines: Description, Effect, Amount, Currency, pencil and ×. "+ Add pricing
 * condition" opens one fresh row (Cancel removes it). A server error `otherConditions.N.*` is about
 * the Nth row that was sent, so blank rows are skipped when the rows are numbered (`sentIndex`).
 */
function OtherConditionsTable({
  env,
  conditions,
  currency,
  contractId,
}: {
  env: ReviewEnv;
  conditions: readonly Record<string, string>[];
  currency: string;
  /** The saved contract, for "Why this value" of a stored row; null on a new contract. */
  contractId: string | null;
}) {
  const rows = useKeyedRows<Record<string, string>>(conditions);
  const [live, setLive] = useState<Record<number, Record<string, string>>>({});
  const blank = rows.rows.map(({ key, line }) => otherRowBlank(live[key] ?? line));
  const track = (key: number) => (values: Record<string, string>) =>
    setLive((prev) => ({ ...prev, [key]: values }));
  return (
    <div className="rv-other" aria-label="Other pricing conditions" role="group">
      {env.error('otherConditions') && (
        <p className="field__error" role="alert">
          {env.error('otherConditions')}
        </p>
      )}
      {rows.rows.length > 0 && (
        <table className="rv-table">
          <thead>
            <tr>
              <th scope="col">Description</th>
              <th scope="col">Effect</th>
              <th scope="col">Amount</th>
              <th scope="col">Currency</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.rows.map(({ key, line, fresh }, n) => {
              const sent = sentIndex(blank, n);
              const errorKey = (f: string) =>
                sent === null ? `otherConditions.none.${f}` : `otherConditions.${sent}.${f}`;
              return (
                <ReviewRow
                  key={key}
                  prefix="other"
                  index={n}
                  fields={OTHER_CONDITION_FIELDS}
                  initial={line}
                  fresh={fresh}
                  openAtStart={false}
                  errorKeys={OTHER_CONDITION_FIELDS.map(errorKey)}
                  label={line.description || `pricing condition ${n + 1}`}
                  columns={5}
                  cells={(v) => [
                    v.description || '—',
                    effectLabels[v.direction === 'add' ? 'add' : 'deduct'],
                    contractId && v.lineNo && v.amount === line.amount ? (
                      <ProvenanceValue
                        objectType="contract"
                        objectId={contractId}
                        field={otherConditionField(Number(v.lineNo))}
                      >
                        {v.amount}
                      </ProvenanceValue>
                    ) : (
                      v.amount || '—'
                    ),
                    v.currency || '—',
                  ]}
                  edit={(v, nameOf) => (
                    <OtherConditionEdit
                      values={v}
                      nameOf={nameOf}
                      error={(f) => env.error(errorKey(f))}
                      onChange={track(key)}
                    />
                  )}
                  onRemove={() => rows.remove(key)}
                  onSaved={track(key)}
                />
              );
            })}
          </tbody>
        </table>
      )}
      <div className="rv-card__add">
        <button
          type="button"
          className="button"
          onClick={() =>
            rows.add({
              description: '',
              direction: 'deduct' satisfies ChargeDirection,
              amount: '',
              currency,
            })
          }
        >
          + Add pricing condition
        </button>
      </div>
    </div>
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
  penalties,
  penaltiesPill,
  saved,
}: {
  env: ReviewEnv;
  charges?: readonly ChargeDraftLine[];
  /** The contract currency, for the cost lines and a new charge. */
  currency: string;
  /** What the cost lines start with. */
  starts: Record<string, string>;
  chargesPill?: ReactNode;
  costsPill?: ReactNode;
  /** The impurity penalty rows (`penalty.N.*`); the card shows when this is given. */
  penalties?: readonly Record<string, string>[];
  penaltiesPill?: ReactNode;
  /**
   * A saved (or new) contract: its charges are the contract's own (code, effect, cost, basis, metal,
   * currency) and it has other pricing conditions (lump sums) under the cost lines.
   */
  saved?: {
    charges: readonly Record<string, string>[];
    otherConditions?: readonly Record<string, string>[];
    contractId?: string | null;
  };
}) {
  const rows = useKeyedRows<ChargeDraftLine>(charges ?? []);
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
      {saved ? (
        <ContractChargesCard env={env} charges={saved.charges} currency={currency} />
      ) : (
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
      )}

      <ReviewCard
        title="Fixed costs and other pricing conditions"
        subtitle="Amounts for the whole contract, in the contract currency."
        pill={costsPill}
      >
        {costLine('fixedCosts', 'Fixed costs')}
        {costLine('freightReimbursement', 'Freight reimbursement')}
        {costLine('freightReimbursementCap', 'Freight reimbursement cap')}
        {saved && (
          <OtherConditionsTable
            env={env}
            conditions={saved.otherConditions ?? []}
            currency={currency}
            contractId={saved.contractId ?? null}
          />
        )}
      </ReviewCard>

      {penalties && (
        <PenaltiesCard
          env={env}
          penalties={penalties}
          currency={currency}
          contractId={saved?.contractId ?? null}
          pill={penaltiesPill}
        />
      )}
    </section>
  );
}
