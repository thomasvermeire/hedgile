import { useId, useState, type ReactNode } from 'react';
import {
  chargeBases,
  chargeBasisLabels,
  chargeDirectionLabels,
  chargeDirections,
  type ChargeBasis,
  type ChargeDirection,
} from './charges';
import { currencyOptions } from '../currencies/currencies';
import type { Material } from '../master-data/materials';
import type { Partner } from '../partners/partners';
import { units } from '../units/units';
import { MOISTURE, MOISTURE_BASIS } from '../quality/contractual';
import { FormField, FormSection, DateField } from '../ui/FormTemplate';
import { formatDate, formatNumber } from '../ui/format';
import { localToday } from '../posting/dates';
import type { RecordTab, SummaryItem } from '../ui/RecordPage';
import {
  directionLabels,
  partnerRoleOf,
  pricingKindLabels,
  pricingKinds,
  qpEventLabels,
  qpEvents,
  qpRuleLabels,
  qpRules,
  quantityBasisLabels,
  quantityBases,
  toleranceHolderLabels,
  toleranceHolders,
  type ContractDetail,
  type Direction,
  type PricingKind,
  type QualityLine,
  type QpEvent,
  type QpRule,
  type QuantityBasis,
} from './contracts';
import {
  formTabs,
  pricingRowRule,
  pricingRowTitle,
  qpFieldsUsed,
  sentIndex,
  tabsWithErrors,
  type FormTabId,
} from './form-view';
import type { ReferenceOption } from './route';

export interface ContractPickers {
  partners: Partner[];
  materials: Material[];
  references: ReferenceOption[];
}

type Errors = Partial<Record<string, string>>;

const MAX_ROWS = 20;

function Text({
  label,
  name,
  value,
  onChange,
  defaultValue,
  error,
  hint,
  placeholder,
  disabled,
}: {
  label: string;
  name: string;
  value?: string;
  onChange?: (value: string) => void;
  defaultValue?: string | null | undefined;
  error?: string | undefined;
  hint?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <FormField label={label} htmlFor={id} error={error} errorId={`${id}-error`}>
      <input
        id={id}
        name={name}
        type="text"
        {...(value !== undefined
          ? { value, onChange: (e) => onChange?.(e.target.value) }
          : { defaultValue: defaultValue ?? '' })}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
      />
      {hint && (
        <p className="muted form-field__hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </FormField>
  );
}

function Pick({
  label,
  name,
  value,
  onChange,
  defaultValue,
  options,
  error,
  blank,
}: {
  label: string;
  name: string;
  value?: string;
  onChange?: (value: string) => void;
  defaultValue?: string | undefined;
  options: { value: string; label: string }[];
  error?: string | undefined;
  blank?: string;
}) {
  const id = useId();
  return (
    <FormField label={label} htmlFor={id} error={error} errorId={`${id}-error`}>
      <select
        id={id}
        name={name}
        {...(value !== undefined
          ? { value, onChange: (e) => onChange?.(e.target.value) }
          : { defaultValue: defaultValue ?? '' })}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        {blank !== undefined && <option value="">{blank}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </FormField>
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="button" onClick={onClick}>
      {children}
    </button>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="button record-row__remove"
      aria-label={label}
      onClick={onClick}
    >
      <span aria-hidden="true">×</span>
    </button>
  );
}

interface PricingRow {
  key: number;
  referenceId: string;
  /** The reference's own label when it is not among the pickable ones (no longer active). */
  known: { metal: string; name: string } | null;
  payablePct: string;
  kind: PricingKind;
  qpRule: QpRule;
  qpN: string;
  qpOffset: string;
  qpMonth: string;
  /** Empty: the month follows the delivery month; else the event whose date sets it. */
  qpEvent: QpEvent | '';
}

interface ChargeRow {
  key: number;
  code: string;
  amountPerWmt: string;
  unitBasis: ChargeBasis;
  direction: ChargeDirection;
  element: string;
  /** Empty follows the contract currency. */
  currency: string;
}
interface LimitRow {
  key: number;
  containerType: string;
  maxWmt: string;
}

/** One list of rows the user adds to and removes from; each row has a stable key. */
function useRows<T extends { key: number }>(initial: () => Omit<T, 'key'>[]) {
  const [state, setState] = useState<{ rows: T[]; next: number }>(() => {
    const rows = initial().map((row, key) => ({ ...row, key }) as T);
    return { rows, next: rows.length };
  });
  return {
    rows: state.rows,
    add: (row: Omit<T, 'key'>) =>
      setState((s) =>
        s.rows.length >= MAX_ROWS
          ? s
          : { rows: [...s.rows, { ...row, key: s.next } as T], next: s.next + 1 }
      ),
    remove: (key: number) => setState((s) => ({ ...s, rows: s.rows.filter((x) => x.key !== key) })),
    update: (key: number, patch: Partial<T>) =>
      setState((s) => ({
        ...s,
        rows: s.rows.map((x) => (x.key === key ? { ...x, ...patch } : x)),
      })),
  };
}

function PricingConditions({
  pickers,
  errors,
  contract,
}: {
  pickers: ContractPickers;
  errors: Errors;
  contract: ContractDetail | null;
}) {
  const { rows, add, remove, update } = useRows<PricingRow>(() =>
    (contract?.items[0]?.pricing ?? []).map((p) => ({
      referenceId: p.metalReferenceId,
      known: { metal: p.metal, name: p.referenceName },
      payablePct: p.payablePct,
      kind: p.kind,
      qpRule: p.qpRule,
      qpN: p.qpN?.toString() ?? '',
      qpOffset: p.qpOffset?.toString() ?? '',
      // An event month is worked out from the event's date, so it is shown, not typed.
      qpMonth: p.qpEvent ? '' : (p.qpMonth ?? ''),
      qpEvent: p.qpEvent ?? '',
    }))
  );
  return (
    <FormSection
      title="Pricing conditions"
      subtitle="One line per payable metal. The quotational period (QP) decides which prices are averaged. Every metal needs a final line; a provisional line is optional."
      columns={1}
      aside={<AddButton onClick={() => add(blankPricing())}>+ Add metal</AddButton>}
    >
      {errors['items.0.pricing'] && <p className="field__error">{errors['items.0.pricing']}</p>}
      {rows.length === 0 && <p className="muted">No metal needs pricing yet.</p>}
      {rows.map((row, n) => {
        const picked = pickers.references.find((r) => r.id === row.referenceId);
        const baseTitle = pricingRowTitle(row.referenceId ? (picked ?? row.known) : null);
        const title = row.kind === 'provisional' ? `${baseTitle} (provisional)` : baseTitle;
        const used = qpFieldsUsed(row.qpRule);
        const err = (field: string) => errors[`items.0.pricing.${n}.${field}`];
        return (
          <div key={row.key} role="group" aria-label={title} className="record-row">
            <div className="record-row__head">
              <strong>{title}</strong>
              <RemoveButton label={`Remove ${title}`} onClick={() => remove(row.key)} />
            </div>
            <div className="record-row__grid">
              <Pick
                label="Reference"
                name={`pricing.${n}.metalReferenceId`}
                value={row.referenceId}
                onChange={(referenceId) => update(row.key, { referenceId })}
                blank="Choose a reference"
                error={err('metalReferenceId')}
                options={[
                  ...pickers.references.map((r) => ({ value: r.id, label: r.name })),
                  ...(row.referenceId && !picked && row.known
                    ? [{ value: row.referenceId, label: row.known.name }]
                    : []),
                ]}
              />
              <Pick
                label="Line"
                name={`pricing.${n}.kind`}
                value={row.kind}
                onChange={(kind) =>
                  update(row.key, { kind: pricingKinds.find((k) => k === kind) ?? 'final' })
                }
                options={pricingKinds.map((k) => ({ value: k, label: pricingKindLabels[k] }))}
                error={err('kind')}
              />
              <Text
                label="Payable %"
                name={`pricing.${n}.payablePct`}
                value={row.payablePct}
                onChange={(payablePct) => update(row.key, { payablePct })}
                error={err('payablePct')}
              />
              <Pick
                label="QP rule"
                name={`pricing.${n}.qpRule`}
                value={row.qpRule}
                onChange={(qpRule) =>
                  update(row.key, { qpRule: qpRules.find((r) => r === qpRule) ?? 'spot' })
                }
                options={qpRules.map((r) => ({ value: r, label: qpRuleLabels[r] }))}
              />
              <Text
                label="Business days"
                name={`pricing.${n}.qpN`}
                value={row.qpN}
                onChange={(qpN) => update(row.key, { qpN })}
                disabled={!used.n}
                error={err('qpN')}
              />
              <Text
                label="Month offset (M+n)"
                name={`pricing.${n}.qpOffset`}
                value={row.qpOffset}
                onChange={(qpOffset) => update(row.key, { qpOffset })}
                disabled={!used.offset}
                error={err('qpOffset')}
              />
              <Pick
                label="Month follows"
                name={`pricing.${n}.qpEvent`}
                value={used.offset ? row.qpEvent : ''}
                onChange={(qpEvent) =>
                  update(row.key, { qpEvent: qpEvents.find((e) => e === qpEvent) ?? '' })
                }
                blank="Delivery month"
                options={qpEvents.map((e) => ({ value: e, label: qpEventLabels[e] }))}
                error={err('qpEvent')}
              />
              <Text
                label="Fixed month"
                name={`pricing.${n}.qpMonth`}
                value={row.qpMonth}
                onChange={(qpMonth) => update(row.key, { qpMonth })}
                disabled={!used.month}
                placeholder="2019-03"
                error={err('qpMonth')}
              />
            </div>
            <p className="muted record-row__rule">{pricingRowRule(row)}</p>
          </div>
        );
      })}
    </FormSection>
  );
}

function blankPricing(): Omit<PricingRow, 'key'> {
  return {
    referenceId: '',
    known: null,
    payablePct: '',
    kind: 'final',
    qpRule: 'spot',
    qpN: '',
    qpOffset: '',
    qpMonth: '',
    qpEvent: '',
  };
}

/** The quality rows of the form: the item's lines, and a moisture (H2O) row last when it has none (last, so a blank one shifts no row number). */
function withMoisture(quality: QualityLine[]): QualityLine[] {
  return quality.some((q) => q.element === MOISTURE)
    ? quality
    : [...quality, { element: MOISTURE, percentage: '', basis: MOISTURE_BASIS }];
}

function Charges({
  errors,
  contract,
  currency,
}: {
  errors: Errors;
  contract: ContractDetail | null;
  currency: string;
}) {
  const charges = useRows<ChargeRow>(() =>
    (contract?.charges ?? []).map((c) => ({
      code: c.code,
      amountPerWmt: c.amountPerWmt,
      unitBasis: c.unitBasis,
      direction: c.direction,
      element: c.element ?? '',
      currency: c.currency === contract?.currency ? '' : c.currency,
    }))
  );
  const limits = useRows<LimitRow>(() =>
    (contract?.containerLimits ?? []).map((l) => ({
      containerType: l.containerType,
      maxWmt: l.maxWmt,
    }))
  );
  const chargeBlank = charges.rows.map((r) => !r.code.trim() && !r.amountPerWmt.trim());
  const limitBlank = limits.rows.map((r) => !r.containerType.trim() && !r.maxWmt.trim());
  return (
    <div className="record-cards">
      <FormSection
        title="Charges"
        subtitle="Unit costs deducted from or added to the price: per wet tonne (WMT), per dry tonne (DMT) or per lb of payable metal."
        columns={1}
        aside={
          <AddButton
            onClick={() =>
              charges.add({
                code: '',
                amountPerWmt: '',
                unitBasis: 'wmt',
                direction: 'deduct',
                element: '',
                currency: '',
              })
            }
          >
            + Add charge
          </AddButton>
        }
      >
        {errors.charges && <p className="field__error">{errors.charges}</p>}
        {charges.rows.length === 0 && <p className="muted">No charges.</p>}
        {charges.rows.map((row, n) => {
          const sent = sentIndex(chargeBlank, n);
          const err = (field: string) =>
            sent === null ? undefined : errors[`charges.${sent}.${field}`];
          return (
            <div
              key={row.key}
              role="group"
              aria-label={`Charge ${row.code || n + 1}`}
              className="record-row record-row--inline"
            >
              <Text
                label="Code"
                name={`charge.${n}.code`}
                value={row.code}
                onChange={(code) => charges.update(row.key, { code })}
                placeholder="S&H, TC"
                error={err('code')}
              />
              <Pick
                label="Deduct or add"
                name={`charge.${n}.direction`}
                value={row.direction}
                onChange={(direction) =>
                  charges.update(row.key, { direction: direction as ChargeDirection })
                }
                options={chargeDirections.map((d) => ({
                  value: d,
                  label: chargeDirectionLabels[d],
                }))}
                error={err('direction')}
              />
              <Text
                label="Unit cost"
                placeholder="0.00"
                name={`charge.${n}.amountPerWmt`}
                value={row.amountPerWmt}
                onChange={(amountPerWmt) => charges.update(row.key, { amountPerWmt })}
                error={err('amountPerWmt')}
              />
              <Pick
                label="Unit basis"
                name={`charge.${n}.unitBasis`}
                value={row.unitBasis}
                onChange={(unitBasis) =>
                  charges.update(row.key, {
                    unitBasis: unitBasis as ChargeBasis,
                    ...(unitBasis === 'payable_lb' ? {} : { element: '' }),
                  })
                }
                options={chargeBases.map((b) => ({ value: b, label: chargeBasisLabels[b] }))}
                error={err('unitBasis')}
              />
              {row.unitBasis === 'payable_lb' && (
                <Text
                  label="Metal"
                  placeholder="Ni"
                  name={`charge.${n}.element`}
                  value={row.element}
                  onChange={(element) => charges.update(row.key, { element })}
                  error={err('element')}
                />
              )}
              <Pick
                label="Currency"
                name={`charge.${n}.currency`}
                value={row.currency || currency}
                onChange={(value) => charges.update(row.key, { currency: value })}
                options={currencyOptions.map((c) => ({ value: c.value, label: c.value }))}
                error={err('currency')}
              />
              <RemoveButton
                label={`Remove charge ${row.code || n + 1}`}
                onClick={() => charges.remove(row.key)}
              />
            </div>
          );
        })}
      </FormSection>
      <FormSection
        title="Delivery maximum per container type"
        subtitle="Most WMT allowed in one container of each type."
        columns={1}
        aside={
          <AddButton onClick={() => limits.add({ containerType: '', maxWmt: '' })}>
            + Add container type
          </AddButton>
        }
      >
        {errors.containerLimits && <p className="field__error">{errors.containerLimits}</p>}
        {limits.rows.length === 0 && <p className="muted">No container limits.</p>}
        {limits.rows.map((row, n) => {
          const sent = sentIndex(limitBlank, n);
          const err = (field: string) =>
            sent === null ? undefined : errors[`containerLimits.${sent}.${field}`];
          return (
            <div
              key={row.key}
              role="group"
              aria-label={`Container type ${row.containerType || n + 1}`}
              className="record-row record-row--inline"
            >
              <Text
                label="Container type"
                name={`limit.${n}.containerType`}
                value={row.containerType}
                onChange={(containerType) => limits.update(row.key, { containerType })}
                placeholder="QNVU/RNOU"
                error={err('containerType')}
              />
              <Text
                label="Max WMT"
                placeholder="0.00"
                name={`limit.${n}.maxWmt`}
                value={row.maxWmt}
                onChange={(maxWmt) => limits.update(row.key, { maxWmt })}
                error={err('maxWmt')}
              />
              <RemoveButton
                label={`Remove container type ${row.containerType || n + 1}`}
                onClick={() => limits.remove(row.key)}
              />
            </div>
          );
        })}
      </FormSection>
    </div>
  );
}

/**
 * The edit tabs of a contract (Details, Item and quality, Pricing conditions, Charges and limits)
 * as one form spread over several panels: `tabs` for the RecordPage (with the error markers),
 * `panel(id)` for the content (undefined for a tab that is not one of these) and the summary strip.
 * The page wraps everything in one `<Form>`; the panels stay mounted, so every field is submitted.
 */
export function useContractForm({
  direction,
  contract,
  pickers,
  errors,
  contractValue,
}: {
  direction: Direction;
  contract: ContractDetail | null;
  pickers: ContractPickers;
  errors: Errors;
  /** The contract value text for the summary strip ("After save" on a new contract). */
  contractValue: string;
}) {
  const item = contract?.items[0];
  const [partnerId, setPartnerId] = useState(contract?.partnerId ?? '');
  const [startDate, setStartDate] = useState(contract?.startDate ?? '');
  const [endDate, setEndDate] = useState(contract?.endDate ?? '');
  const [currency, setCurrency] = useState(contract?.currency ?? 'USD');
  const [provisionalPct, setProvisionalPct] = useState(contract?.provisionalPct ?? '90');
  const [materialId, setMaterialId] = useState(item?.materialId ?? '');
  const [quantity, setQuantity] = useState(item?.quantity ?? '');
  const [unit, setUnit] = useState<string>(item?.unit ?? 'mt');
  const [quantityBasis, setQuantityBasis] = useState<QuantityBasis | ''>(item?.quantityBasis ?? '');
  const multiItem = (contract?.items.length ?? 0) > 1;
  const labels = directionLabels[direction];
  const role = partnerRoleOf[direction] === 'vendor' ? 'Vendor' : 'Customer';
  const withErrors = tabsWithErrors(errors);

  const tabs: RecordTab[] = formTabs.map((t) => ({
    id: t.id,
    label: t.label,
    hasError: withErrors.has(t.id),
  }));

  const partner = pickers.partners.find((p) => p.id === partnerId);
  const material = pickers.materials.find((m) => m.id === materialId);
  const summary: SummaryItem[] = [
    { label: role, value: partner ? partner.name : 'Not chosen yet' },
    {
      label: 'Period',
      value:
        startDate && endDate ? `${formatDate(startDate)} – ${formatDate(endDate)}` : 'Not set yet',
    },
    {
      label: 'Material · quantity',
      value: material
        ? `${material.name}${quantity.trim() ? ` · ${formatNumber(quantity.trim())} ${unit}` : ''}`
        : 'Not chosen yet',
    },
    { label: 'Currency · provisional', value: `${currency} · ${provisionalPct || '0'} %` },
    { label: 'Contract value', value: contractValue },
  ];

  const note = (
    <p className="muted">
      This contract has several items; edit it from its overview once item editing is available
      there.
    </p>
  );

  function panel(id: string): ReactNode | undefined {
    if (!formTabs.some((t) => t.id === (id as FormTabId))) return undefined;
    if (multiItem) return note;
    switch (id as FormTabId) {
      case 'details':
        return (
          <>
            {contract && <input type="hidden" name="id" value={contract.id} />}
            <FormSection
              title="Parties and period"
              subtitle="Who the contract is with and when it runs."
              columns={3}
            >
              <Pick
                label={role}
                name="partnerId"
                value={partnerId}
                onChange={setPartnerId}
                error={errors.partnerId}
                blank="Choose…"
                options={pickers.partners.map((p) => ({
                  value: p.id,
                  label: `${p.number} · ${p.name}`,
                }))}
              />
              <Text
                label={`${role} contract number`}
                name="externalNumber"
                defaultValue={contract?.externalNumber}
                hint="Their reference"
                error={errors.externalNumber}
              />
              {contract ? (
                <DateField
                  label="Posting date"
                  name="postingDateShown"
                  defaultValue={contract.postingDate}
                  readOnly
                />
              ) : (
                <DateField
                  label="Posting date"
                  name="postingDate"
                  defaultValue={localToday()}
                  error={errors.postingDate}
                />
              )}
              <DateField
                label="Start date"
                name="startDate"
                defaultValue={contract?.startDate ?? ''}
                onValueChange={setStartDate}
                error={errors.startDate}
              />
              <DateField
                label="End date"
                name="endDate"
                defaultValue={contract?.endDate ?? ''}
                onValueChange={setEndDate}
                error={errors.endDate}
              />
              <DateField
                label="Delivery date"
                name="deliveryDate"
                defaultValue={contract?.deliveryDate ?? ''}
                error={errors.deliveryDate}
              />
            </FormSection>
            <FormSection
              title="Our reference"
              subtitle="Our contract number as the buyer writes it; the number above is the counterparty's."
              columns={3}
            >
              <Text
                label="Our contract number"
                name="ourReference"
                defaultValue={contract?.ourReference}
                hint="Our reference"
                error={errors.ourReference}
              />
            </FormSection>
            <FormSection
              title="Delivery terms"
              subtitle="When the goods are expected, and the date a pricing month can follow."
              columns={3}
            >
              <Text
                label="Expected delivery month"
                name="expectedDeliveryMonth"
                defaultValue={contract?.expectedDeliveryMonth}
                placeholder="2018-12"
                error={errors.expectedDeliveryMonth}
              />
              <Text
                label="Expected shipment month"
                name="expectedShipmentMonth"
                defaultValue={contract?.expectedShipmentMonth}
                placeholder="2019-01"
                error={errors.expectedShipmentMonth}
              />
              <DateField
                label="Holding title certificate date"
                name="holdingTitleDate"
                defaultValue={contract?.holdingTitleDate ?? ''}
                error={errors.holdingTitleDate}
              />
            </FormSection>
            <FormSection
              title="Quantity terms"
              subtitle="What the quantity is stated in, and who may use the tolerance."
              columns={3}
            >
              <Pick
                label="Quantity basis"
                name="quantityBasis"
                value={quantityBasis}
                onChange={(v) => setQuantityBasis(quantityBases.find((b) => b === v) ?? '')}
                blank="Not set"
                options={quantityBases.map((b) => ({ value: b, label: quantityBasisLabels[b] }))}
                error={errors['items.0.quantityBasis']}
              />
              <Text
                label="Contained metal element"
                name="quantityBasisElement"
                defaultValue={item?.quantityBasisElement}
                disabled={quantityBasis !== 'contained_metal'}
                placeholder="Ni"
                error={errors['items.0.quantityBasisElement']}
              />
              <Pick
                label="Tolerance option holder"
                name="toleranceOption"
                defaultValue={item?.toleranceOption ?? ''}
                blank="Not set"
                options={toleranceHolders.map((h) => ({
                  value: h,
                  label: toleranceHolderLabels[h],
                }))}
                error={errors['items.0.toleranceOption']}
              />
            </FormSection>
            <FormSection
              title="Commercial terms"
              subtitle="Settlement currency, provisional invoicing and costs outside the per-WMT charges."
              columns={3}
            >
              <Pick
                label="Currency"
                name="currency"
                value={currency}
                onChange={setCurrency}
                error={errors.currency}
                options={currencyOptions.map((c) => ({ value: c.value, label: c.value }))}
              />
              <Text
                label="Spot exchange rate"
                name="spotExchangeRate"
                defaultValue={contract?.spotExchangeRate ?? '1'}
                error={errors.spotExchangeRate}
              />
              <Text
                label="Provisional %"
                name="provisionalPct"
                value={provisionalPct}
                onChange={setProvisionalPct}
                hint="Share paid on the provisional invoice"
                error={errors.provisionalPct}
              />
              <Text
                label="Fixed costs"
                placeholder="0.00"
                name="fixedCosts"
                defaultValue={contract?.fixedCosts}
                error={errors.fixedCosts}
              />
              <Text
                label="Freight reimbursement"
                placeholder="0.00"
                name="freightReimbursement"
                defaultValue={contract?.freightReimbursement}
                error={errors.freightReimbursement}
              />
              <Text
                label="Freight reimbursement cap"
                placeholder="0.00"
                name="freightReimbursementCap"
                defaultValue={contract?.freightReimbursementCap}
                hint="Most freight that is reimbursed"
                error={errors.freightReimbursementCap}
              />
              <Text
                label="Days to pay the provisional invoice"
                name="paymentDaysProvisional"
                defaultValue={contract?.paymentDaysProvisional?.toString()}
                error={errors.paymentDaysProvisional}
              />
              <Text
                label="Days to pay the final invoice"
                name="paymentDaysFinal"
                defaultValue={contract?.paymentDaysFinal?.toString()}
                error={errors.paymentDaysFinal}
              />
            </FormSection>
          </>
        );
      case 'item':
        return (
          <>
            <FormSection
              title="Item"
              subtitle="The material bought and the agreed quantity."
              columns={3}
            >
              <Pick
                label="Material"
                name="materialId"
                value={materialId}
                onChange={setMaterialId}
                error={errors['items.0.materialId']}
                blank="Choose…"
                options={pickers.materials.map((m) => ({
                  value: m.id,
                  label: `${m.code} · ${m.name}`,
                }))}
              />
              <Text
                label="Quantity"
                name="quantity"
                value={quantity}
                onChange={setQuantity}
                error={errors['items.0.quantity']}
              />
              <Pick
                label="Unit"
                name="unit"
                value={unit}
                onChange={setUnit}
                error={errors['items.0.unit']}
                options={units.map((u) => ({ value: u, label: u }))}
              />
              <Text
                label="Tolerance ± %"
                name="tolerancePct"
                defaultValue={item?.tolerancePct ?? '0'}
                error={errors['items.0.tolerancePct']}
              />
              <Text
                label="Quality specification"
                name="qualitySpec"
                defaultValue={item?.qualitySpec}
                error={errors['items.0.qualitySpec']}
              />
              {errors.items && <p className="field__error">{errors.items}</p>}
            </FormSection>
            <FormSection
              title="Contractual analysis"
              subtitle="The quality the contract is made on: min and max per element, moisture included. It starts as the material's typical analysis; leave min and max empty for no limit."
              columns={1}
            >
              {item && item.quality.length > 0 ? (
                <table className="process-table">
                  <thead>
                    <tr>
                      <th>Element</th>
                      <th>Basis</th>
                      <th>Typical %</th>
                      <th>Min %</th>
                      <th>Max %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {withMoisture(item.quality).map((q, n) => (
                      <tr key={q.element}>
                        <td>
                          {q.element}
                          <input type="hidden" name={`quality.${n}.element`} value={q.element} />
                          <input type="hidden" name={`quality.${n}.basis`} value={q.basis} />
                        </td>
                        <td>{q.basis}</td>
                        <td>
                          <input
                            aria-label={`${q.element} typical %`}
                            name={`quality.${n}.percentage`}
                            defaultValue={q.percentage}
                          />
                        </td>
                        <td>
                          <input
                            aria-label={`${q.element} min %`}
                            name={`quality.${n}.minPct`}
                            defaultValue={q.minPct ?? ''}
                            aria-invalid={errors[`items.0.quality.${n}.minPct`] ? true : undefined}
                          />
                          {errors[`items.0.quality.${n}.minPct`] && (
                            <p className="field__error">{errors[`items.0.quality.${n}.minPct`]}</p>
                          )}
                        </td>
                        <td>
                          <input
                            aria-label={`${q.element} max %`}
                            name={`quality.${n}.maxPct`}
                            defaultValue={q.maxPct ?? ''}
                            aria-invalid={errors[`items.0.quality.${n}.maxPct`] ? true : undefined}
                          />
                          {errors[`items.0.quality.${n}.maxPct`] && (
                            <p className="field__error">{errors[`items.0.quality.${n}.maxPct`]}</p>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="muted">
                  The quality starts as the material’s typical analysis; set its min and max here
                  after the first save.
                </p>
              )}
            </FormSection>
          </>
        );
      case 'pricing-conditions':
        return <PricingConditions pickers={pickers} errors={errors} contract={contract} />;
      case 'charges':
        return <Charges errors={errors} contract={contract} currency={currency} />;
    }
  }

  return {
    tabs,
    panel,
    summary,
    hasErrors: withErrors.size > 0,
    editable: !multiItem,
    title: contract ? contract.number : `New ${labels.singular.toLowerCase()}`,
  };
}
