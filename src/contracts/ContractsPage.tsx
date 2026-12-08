import { Form, Link, useNavigation, useOutletContext } from 'react-router';
import type { Material } from '../master-data/materials';
import type { SessionInfo } from '../navigation/session';
import type { Partner } from '../partners/partners';
import { currencyOptions } from '../currencies/currencies';
import { units } from '../units/units';
import { CardList } from '../ui/CardList';
import { Field } from '../ui/Field';
import { PostingDateField } from '../ui/PostingDateField';
import {
  directionLabels,
  qpRuleLabels,
  qpRules,
  qpRuleText,
  type ContractDetail,
  type ContractSummary,
  type Direction,
} from './contracts';
import type { ReferenceOption } from './route';

interface ContractsPageProps {
  direction: Direction;
  contracts: ContractSummary[];
  editing: ContractDetail | null;
  creating?: boolean;
  pickers: { partners: Partner[]; materials: Material[]; references: ReferenceOption[] } | null;
  errors?: Partial<Record<string, string>> | undefined;
}

const EXTRA_ROWS = 1;
const MIN_ROWS = 3;

function Select({
  label,
  name,
  defaultValue,
  options,
  error,
  blank,
}: {
  label: string;
  name: string;
  defaultValue?: string | undefined;
  options: { value: string; label: string }[];
  error?: string | undefined;
  blank?: string;
}) {
  return (
    <div className="field">
      <label>
        {label}
        <select
          name={name}
          defaultValue={defaultValue ?? ''}
          aria-invalid={error ? true : undefined}
        >
          {blank !== undefined && <option value="">{blank}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {error && <p className="field__error">{error}</p>}
    </div>
  );
}

/** Contracts as cards (each opens its overview) with the contract form beside them. */
export function ContractsPage({
  direction,
  contracts,
  editing,
  pickers,
  errors = {},
}: ContractsPageProps) {
  const labels = directionLabels[direction];
  const base = `/process/${labels.menu}/contracts`;
  const busy = useNavigation().state === 'submitting';
  const session = useOutletContext<SessionInfo | undefined>();
  const multiItem = (editing?.items.length ?? 0) > 1;
  const item = editing?.items[0];
  const pricing = item?.pricing ?? [];
  const charges = editing?.charges ?? [];
  const limits = editing?.containerLimits ?? [];
  const rowsFor = (n: number) => Math.max(n + EXTRA_ROWS, MIN_ROWS);

  return (
    <>
      <p className="breadcrumb">Process / {direction === 'purchase' ? 'Purchasing' : 'Sales'}</p>
      <h1>Contracts</h1>
      <div className={pickers ? 'split' : undefined}>
        <CardList
          title={labels.plural}
          createTo="?new"
          createLabel={`Create ${labels.singular.toLowerCase()}`}
          items={contracts.map((c) => ({
            id: c.id,
            title: c.number,
            subtitle: `${c.partnerName} · ${c.startDate} to ${c.endDate}`,
            details: <Link to={`${base}/${c.id}`}>Open overview</Link>,
            editTo: `?edit=${c.id}`,
          }))}
          emptyText="No contracts yet."
        />
        {pickers && multiItem && (
          <section className="panel-form">
            <h2>{editing?.number}</h2>
            <p className="muted">
              This contract has several items; edit it from its overview once item editing is
              available there.
            </p>
          </section>
        )}
        {pickers && !multiItem && (
          <Form method="post" className="panel-form" key={editing?.id ?? 'new'}>
            <h2>{editing ? `Edit ${editing.number}` : `New ${labels.singular.toLowerCase()}`}</h2>
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <Select
              label={direction === 'purchase' ? 'Vendor' : 'Customer'}
              name="partnerId"
              defaultValue={editing?.partnerId}
              error={errors.partnerId}
              blank="Choose…"
              options={pickers.partners.map((p) => ({
                value: p.id,
                label: `${p.number} · ${p.name}`,
              }))}
            />
            <Field
              label="Start date"
              name="startDate"
              type="date"
              defaultValue={editing?.startDate}
              error={errors.startDate}
              required
            />
            <Field
              label="End date"
              name="endDate"
              type="date"
              defaultValue={editing?.endDate}
              error={errors.endDate}
              required
            />
            <Select
              label="Currency"
              name="currency"
              defaultValue={editing?.currency ?? 'USD'}
              error={errors.currency}
              options={currencyOptions.map((c) => ({ value: c.value, label: c.value }))}
            />
            {!editing && (
              <PostingDateField testMode={session?.testMode ?? false} error={errors.postingDate} />
            )}
            <Field
              label="Provisional %"
              name="provisionalPct"
              defaultValue={editing?.provisionalPct ?? '90'}
              error={errors.provisionalPct}
            />
            <Field
              label="Spot exchange rate"
              name="spotExchangeRate"
              defaultValue={editing?.spotExchangeRate ?? '1'}
              error={errors.spotExchangeRate}
            />
            <Field
              label="Delivery date"
              name="deliveryDate"
              type="date"
              defaultValue={editing?.deliveryDate}
              error={errors.deliveryDate}
            />
            <Field
              label="Fixed costs"
              name="fixedCosts"
              defaultValue={editing?.fixedCosts}
              error={errors.fixedCosts}
            />
            <Field
              label="Freight reimbursement"
              name="freightReimbursement"
              defaultValue={editing?.freightReimbursement}
              error={errors.freightReimbursement}
            />

            <h3>Charges per WMT</h3>
            {Array.from({ length: rowsFor(charges.length) }, (_, n) => (
              <div className="form-row" key={n}>
                <Field
                  label="Code"
                  name={`charge.${n}.code`}
                  defaultValue={charges[n]?.code}
                  placeholder="S&H, TC"
                />
                <Field
                  label="Per WMT"
                  name={`charge.${n}.amountPerWmt`}
                  defaultValue={charges[n]?.amountPerWmt}
                />
              </div>
            ))}
            {errors.charges && <p className="field__error">{errors.charges}</p>}

            <h3>Delivery maximum per container type (WMT)</h3>
            {Array.from({ length: rowsFor(limits.length) }, (_, n) => (
              <div className="form-row" key={n}>
                <Field
                  label="Container type"
                  name={`limit.${n}.containerType`}
                  defaultValue={limits[n]?.containerType}
                  placeholder="QNVU/RNOU"
                />
                <Field
                  label="Max WMT"
                  name={`limit.${n}.maxWmt`}
                  defaultValue={limits[n]?.maxWmt}
                />
              </div>
            ))}
            {errors.containerLimits && <p className="field__error">{errors.containerLimits}</p>}

            <h3>Item</h3>
            <Select
              label="Material"
              name="materialId"
              defaultValue={item?.materialId}
              error={errors['items.0.materialId']}
              blank="Choose…"
              options={pickers.materials.map((m) => ({
                value: m.id,
                label: `${m.code} · ${m.name}`,
              }))}
            />
            <Field
              label="Quantity"
              name="quantity"
              defaultValue={item?.quantity}
              error={errors['items.0.quantity']}
              required
            />
            <Select
              label="Unit"
              name="unit"
              defaultValue={item?.unit ?? 'mt'}
              options={units.map((u) => ({ value: u, label: u }))}
            />
            <Field
              label="Tolerance ± %"
              name="tolerancePct"
              defaultValue={item?.tolerancePct ?? '0'}
              error={errors['items.0.tolerancePct']}
            />
            <Field
              label="Quality specification"
              name="qualitySpec"
              defaultValue={item?.qualitySpec}
            />
            <h3>Quality</h3>
            {item && item.quality.length > 0 ? (
              item.quality.map((q, n) => (
                <div className="form-row" key={q.element}>
                  <input type="hidden" name={`quality.${n}.element`} value={q.element} />
                  <input type="hidden" name={`quality.${n}.basis`} value={q.basis} />
                  <Field
                    label={`${q.element} typical % (${q.basis})`}
                    name={`quality.${n}.percentage`}
                    defaultValue={q.percentage}
                  />
                  <Field
                    label={`${q.element} min %`}
                    name={`quality.${n}.minPct`}
                    defaultValue={q.minPct}
                    error={errors[`items.0.quality.${n}.minPct`]}
                  />
                  <Field
                    label={`${q.element} max %`}
                    name={`quality.${n}.maxPct`}
                    defaultValue={q.maxPct}
                    error={errors[`items.0.quality.${n}.maxPct`]}
                  />
                </div>
              ))
            ) : (
              <p className="muted">
                The quality starts as the material’s typical analysis; set its min and max here
                after the first save.
              </p>
            )}

            <h3>Pricing conditions</h3>
            {Array.from({ length: rowsFor(pricing.length) }, (_, n) => (
              <fieldset className="form-row" key={n}>
                <legend>Metal {n + 1}</legend>
                <Select
                  label="Reference"
                  name={`pricing.${n}.metalReferenceId`}
                  defaultValue={pricing[n]?.metalReferenceId}
                  blank="—"
                  options={pickers.references.map((r) => ({ value: r.id, label: r.name }))}
                />
                <Field
                  label="Payable %"
                  name={`pricing.${n}.payablePct`}
                  defaultValue={pricing[n]?.payablePct}
                />
                <Select
                  label="QP rule"
                  name={`pricing.${n}.qpRule`}
                  defaultValue={pricing[n]?.qpRule ?? 'spot'}
                  options={qpRules.map((r) => ({ value: r, label: qpRuleLabels[r] }))}
                />
                <Field
                  label="Business days"
                  name={`pricing.${n}.qpN`}
                  defaultValue={pricing[n]?.qpN?.toString()}
                />
                <Field
                  label="Month offset (M+n)"
                  name={`pricing.${n}.qpOffset`}
                  defaultValue={pricing[n]?.qpOffset?.toString()}
                />
                <Field
                  label="Fixed month"
                  name={`pricing.${n}.qpMonth`}
                  defaultValue={pricing[n]?.qpMonth}
                  placeholder="2019-03"
                />
                {pricing[n] && <p className="muted">{qpRuleText(pricing[n])}</p>}
              </fieldset>
            ))}
            {errors['items.0.pricing'] && (
              <p className="field__error">{errors['items.0.pricing']}</p>
            )}
            {errors.items && <p className="field__error">{errors.items}</p>}

            <div className="form-actions">
              <button type="submit" className="button button--primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save contract'}
              </button>
              <Link to={base} className="button">
                Cancel
              </Link>
            </div>
          </Form>
        )}
      </div>
    </>
  );
}
