import { useId } from 'react';
import { Form, useActionData, useNavigation, useOutletContext } from 'react-router';
import type { Direction } from '../contracts/contracts';
import { directionLabels } from '../contracts/contracts';
import type { SessionInfo } from '../navigation/session';
import { units } from '../units/units';
import { Field } from '../ui/Field';
import { PostingDateField } from '../ui/PostingDateField';
import { PostingDates } from '../ui/PostingDates';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { rowClassName } from '../ui/rows';
import { isBackdated, today } from '../posting/dates';
import type { CallOff, Delivery } from './deliveries';
import type { ContractWithItems } from './route';

type Errors = Partial<Record<string, string>>;

export function useErrors(): Errors {
  const result = useActionData<{ errors?: Errors } | undefined>();
  return result?.errors ?? {};
}

const sectionLabels = { purchase: 'Purchasing', sales: 'Sales', quality: 'Quality' } as const;

export function Heading({ direction, title }: { direction: Direction | 'quality'; title: string }) {
  return (
    <>
      <p className="breadcrumb">Process / {sectionLabels[direction]}</p>
      <h1>{title}</h1>
    </>
  );
}

export function Select({
  label,
  name,
  options,
  error,
  defaultValue,
  onChange,
}: {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  error?: string | undefined;
  defaultValue?: string;
  /** Called with the chosen value (for a select that narrows another one). */
  onChange?: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue ?? ''}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <option value="">Choose…</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {error && (
        <p className="field__error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

export function SubmitButton({ label }: { label: string }) {
  const busy = useNavigation().state === 'submitting';
  return (
    <button type="submit" className="button button--primary" disabled={busy}>
      {busy ? 'Saving…' : label}
    </button>
  );
}

export function useTestMode(): boolean {
  return useOutletContext<SessionInfo | undefined>()?.testMode ?? false;
}

export function CallOffsPage({
  direction,
  callOffs,
  contracts,
}: {
  direction: Direction;
  callOffs: CallOff[];
  contracts: ContractWithItems[];
}) {
  const errors = useErrors();
  const testMode = useTestMode();
  return (
    <>
      <Heading direction={direction} title="Call-offs" />
      <table className="process-table">
        <thead>
          <tr>
            <th>Call-off</th>
            <th>Contract</th>
            <th>Quantity</th>
            <th>Date</th>
            <th>Dates</th>
          </tr>
        </thead>
        <tbody>
          {callOffs.map((o) => (
            <tr
              key={o.id}
              className={rowClassName({ backtrading: isBackdated(o.postingDate, o.systemDate) })}
            >
              <td>{o.number}</td>
              <td>{o.contractNumber}</td>
              <td>
                <ProvenanceValue objectType="call_off" objectId={o.id} field="quantity">
                  {o.quantity} {o.unit}
                </ProvenanceValue>
              </td>
              <td>{o.callOffDate}</td>
              <td>
                <PostingDates systemDate={o.systemDate} postingDate={o.postingDate} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Form method="post" className="panel-form">
        <h2>New call-off</h2>
        <Select
          label={`${directionLabels[direction].singular} item`}
          name="contractItem"
          error={errors.contractId ?? errors.itemId}
          options={contracts.flatMap((c) =>
            c.items.map((i) => ({
              value: `${c.id}|${i.id}`,
              label: `${c.number} · ${i.materialCode} · ${i.quantity} ${i.unit}`,
            }))
          )}
        />
        <Field label="Quantity" name="quantity" error={errors.quantity} required />
        <Select
          label="Unit"
          name="unit"
          defaultValue="mt"
          options={units.map((u) => ({ value: u, label: u }))}
        />
        <Field
          label="Call-off date"
          name="callOffDate"
          type="date"
          error={errors.callOffDate}
          required
        />
        <PostingDateField testMode={testMode} error={errors.postingDate} />
        <SubmitButton label="Save call-off" />
      </Form>
    </>
  );
}

export function DeliveriesPage({
  direction,
  deliveries,
  callOffs,
}: {
  direction: Direction;
  deliveries: Delivery[];
  callOffs: CallOff[];
}) {
  const errors = useErrors();
  const testMode = useTestMode();
  return (
    <>
      <Heading
        direction={direction}
        title={direction === 'purchase' ? 'Deliveries (inbound)' : 'Deliveries'}
      />
      <table className="process-table">
        <thead>
          <tr>
            <th>Delivery</th>
            <th>Call-off</th>
            <th>Date</th>
            <th>Container</th>
            <th>Dates</th>
          </tr>
        </thead>
        <tbody>
          {deliveries.map((d) => (
            <tr
              key={d.id}
              className={rowClassName({ backtrading: isBackdated(d.postingDate, d.systemDate) })}
            >
              <td>{d.number}</td>
              <td>{d.callOffNumber}</td>
              <td>{d.deliveryDate}</td>
              <td>{d.containerType ?? '—'}</td>
              <td>
                <PostingDates systemDate={d.systemDate} postingDate={d.postingDate} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Form method="post" className="panel-form">
        <h2>New delivery</h2>
        <Select
          label="Call-off"
          name="callOffId"
          error={errors.callOffId}
          options={callOffs.map((o) => ({
            value: o.id,
            label: `${o.number} · ${o.quantity} ${o.unit}`,
          }))}
        />
        <Field
          label="Delivery date"
          name="deliveryDate"
          type="date"
          defaultValue={today()}
          error={errors.deliveryDate}
          required
        />
        <Field label="Container type" name="containerType" error={errors.containerType} />
        <PostingDateField testMode={testMode} error={errors.postingDate} />
        <SubmitButton label="Save delivery" />
      </Form>
    </>
  );
}
