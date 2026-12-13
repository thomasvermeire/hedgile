import { useId, useState, type ReactNode } from 'react';
import { sentIndex } from '../contracts/form-view';
import {
  penaltyField,
  penaltyRateBasisLabels,
  penaltyRateBases,
  penaltyUnitLabels,
  penaltyUnits,
  type PenaltyRateBasis,
  type PenaltyUnit,
} from '../contracts/penalties';
import { currencyOptions } from '../currencies/currencies';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { ReviewCard, ReviewRow, useKeyedRows, type ReviewEnv } from './ReviewLine';

/** What a penalty row posts (`penalty.N.*`); `contractBody` and `confirmBody` read the same names. */
export const PENALTY_FIELDS = [
  'elements',
  'unit',
  'freeLimit',
  'step',
  'ratePerStep',
  'currency',
  'rateBasis',
  'rejectionLimit',
  'proRata',
  'cap',
  'itemLineNo',
] as const;

type Values = Record<string, string>;

/** A row is sent once it has an element, a free limit or a rate. */
export const penaltyRowBlank = (v: Values) =>
  !v.elements?.trim() && !v.freeLimit?.trim() && !v.ratePerStep?.trim();

const unitOf = (v: Values): PenaltyUnit =>
  (penaltyUnits as readonly string[]).includes(v.unit ?? '') ? (v.unit as PenaltyUnit) : 'pct';
const basisOf = (v: Values): PenaltyRateBasis => (v.rateBasis === 'wmt' ? 'wmt' : 'dmt');

function PenaltyEdit({
  values,
  nameOf,
  error,
  onChange,
}: {
  values: Values;
  nameOf: (field: string) => string;
  error: (field: string) => string | undefined;
  onChange: (values: Values) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState<Values>(values);
  const change = (field: string, value: string) => {
    const next = { ...typed, [field]: value };
    setTyped(next);
    onChange(next);
  };
  const invalid = (field: string) => (error(field) ? true : undefined);
  const message = (field: string) => error(field) && <p className="field__error">{error(field)}</p>;
  const text = (field: string, label: string, placeholder: string): ReactNode => (
    <div className="field">
      <label htmlFor={`${id}-${field}`}>{label}</label>
      <input
        id={`${id}-${field}`}
        name={nameOf(field)}
        inputMode={field === 'elements' ? 'text' : 'decimal'}
        value={typed[field] ?? ''}
        placeholder={placeholder}
        aria-invalid={invalid(field)}
        onChange={(e) => change(field, e.target.value)}
      />
      {message(field)}
    </div>
  );
  const select = (field: string, label: string, options: [string, string][]): ReactNode => (
    <div className="field">
      <label htmlFor={`${id}-${field}`}>{label}</label>
      <select
        id={`${id}-${field}`}
        name={nameOf(field)}
        value={typed[field] ?? options[0]?.[0] ?? ''}
        aria-invalid={invalid(field)}
        onChange={(e) => change(field, e.target.value)}
      >
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
      {message(field)}
    </div>
  );
  return (
    <>
      {text('elements', 'Element', 'e.g. As or Pb+Zn')}
      {select(
        'unit',
        'Unit',
        penaltyUnits.map((u) => [u, penaltyUnitLabels[u]])
      )}
      {text('freeLimit', 'Free limit', 'e.g. 0.20')}
      {text('step', 'Step', 'e.g. 0.10')}
      {text('ratePerStep', 'Rate per step', 'e.g. 3.00')}
      {select(
        'currency',
        'Currency',
        currencyOptions.map((c) => [c.value, c.value])
      )}
      {select(
        'rateBasis',
        'Rate basis',
        penaltyRateBases.map((b) => [b, penaltyRateBasisLabels[b]])
      )}
      {text('rejectionLimit', 'Rejection limit', 'Optional')}
      {select('proRata', 'Pro rata', [
        ['false', 'No'],
        ['true', 'Yes'],
      ])}
      {text('cap', 'Cap', 'Optional')}
    </>
  );
}

/**
 * The impurity penalty schedule of a contract as a table: Element, Free limit, Step and rate, Rejection
 * limit, Pro rata, Cap, pencil and ×. "+ Add penalty" opens one fresh row (Cancel removes it). A server
 * error `penalties.N.*` is about the Nth row that was sent, so blank rows are skipped when the rows
 * are numbered (`sentIndex`). A contract with no penalty clause has no rows, which is normal.
 */
export function PenaltiesCard({
  env,
  penalties,
  currency,
  contractId,
  pill,
}: {
  env: ReviewEnv;
  penalties: readonly Values[];
  currency: string;
  /** The saved contract, for "Why this value" of a stored row; null on a new contract or a draft. */
  contractId: string | null;
  pill?: ReactNode;
}) {
  const rows = useKeyedRows<Values>(penalties);
  const [live, setLive] = useState<Record<number, Values>>({});
  const blank = rows.rows.map(({ key, line }) => penaltyRowBlank(live[key] ?? line));
  const track = (key: number) => (values: Values) => setLive((p) => ({ ...p, [key]: values }));
  return (
    <ReviewCard
      title="Impurity penalties"
      subtitle="Nothing is charged up to the free limit, then the rate per step above it."
      pill={pill}
      wide
    >
      {env.error('penalties') && (
        <p className="field__error" role="alert">
          {env.error('penalties')}
        </p>
      )}
      {rows.rows.length === 0 && <p className="muted rv-empty">No penalty clause.</p>}
      {rows.rows.length > 0 && (
        <table className="rv-table" aria-label="Impurity penalties">
          <thead>
            <tr>
              <th scope="col">Element</th>
              <th scope="col">Free limit</th>
              <th scope="col">Penalty</th>
              <th scope="col">Rejection limit</th>
              <th scope="col">Pro rata</th>
              <th scope="col">Cap</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.rows.map(({ key, line, fresh }, n) => {
              const sent = sentIndex(blank, n);
              const errorKey = (f: string) =>
                sent === null ? `penalties.none.${f}` : `penalties.${sent}.${f}`;
              return (
                <ReviewRow
                  key={key}
                  prefix="penalty"
                  index={n}
                  fields={PENALTY_FIELDS}
                  initial={line}
                  fresh={fresh}
                  openAtStart={false}
                  errorKeys={PENALTY_FIELDS.map(errorKey)}
                  label={live[key]?.elements || line.elements || `penalty ${n + 1}`}
                  columns={7}
                  overrides={{ itemLineNo: line.itemLineNo ?? '' }}
                  cells={(v) => {
                    const unit = penaltyUnitLabels[unitOf(v)];
                    const cur = v.currency || currency;
                    const rate = `${v.ratePerStep || '—'}`;
                    return [
                      v.elements || '—',
                      v.freeLimit ? `${v.freeLimit} ${unit}` : '—',
                      <>
                        {contractId && v.lineNo && v.ratePerStep === line.ratePerStep ? (
                          <ProvenanceValue
                            objectType="contract"
                            objectId={contractId}
                            field={penaltyField(Number(v.lineNo))}
                          >
                            {rate}
                          </ProvenanceValue>
                        ) : (
                          rate
                        )}{' '}
                        {cur} per {v.step || '—'} {unit} above, {penaltyRateBasisLabels[basisOf(v)]}
                      </>,
                      v.rejectionLimit ? `${v.rejectionLimit} ${unit}` : '—',
                      v.proRata === 'true' ? 'Yes' : 'No',
                      v.cap ? `${v.cap} ${cur}` : '—',
                    ];
                  }}
                  edit={(v, nameOf) => (
                    <PenaltyEdit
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
              elements: '',
              unit: 'pct',
              freeLimit: '',
              step: '',
              ratePerStep: '',
              currency,
              rateBasis: 'dmt',
              rejectionLimit: '',
              proRata: 'false',
              cap: '',
              itemLineNo: '',
            })
          }
        >
          + Add penalty
        </button>
      </div>
    </ReviewCard>
  );
}
