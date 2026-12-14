import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  qpEventLabels,
  qpEvents,
  qpRuleLabels,
  qpRules,
  pricingKindLabels,
  pricingKinds,
  quantityBasisLabels,
  quantityBases,
  toleranceHolderLabels,
  toleranceHolders,
} from '../contracts/contracts';
import { incotermRules, incotermVersions } from '../contracts/incoterms';
import { currencyOptions } from '../currencies/currencies';
import { Select } from '../deliveries/ProcessPages';
import { countryOptions } from '../ui/countries';
import { Field } from '../ui/Field';
import { units } from '../units/units';
import { pickByName, prefillFor, type ContractDocumentKind } from './confirm-form';
import {
  finalLineMessage,
  metalsWithoutFinal,
  parseAnalysisLines,
  parseChargeLines,
  parsePenaltyLines,
  parsePricingLines,
  type AnalysisDraftLine,
  type ChargeDraftLine,
  type PenaltyDraftLine,
  type PricingDraftLine,
} from './contract-draft';
import type { ConfirmOptions } from './ConfirmDocumentFields';
import type { DraftFields } from './kinds';

/** The pieces of the contract draft form, so a screen can lay them out on its own tabs. */
export interface ContractParts {
  vendor: ReactNode;
  notices: ReactNode;
  refs: ReactNode;
  dates: ReactNode;
  months: ReactNode;
  currency: ReactNode;
  provisional: ReactNode;
  paymentTerms: ReactNode;
  costs: ReactNode;
  material: ReactNode;
  quantity: ReactNode;
  tolerance: ReactNode;
  charges: ReactNode;
  pricing: ReactNode;
  analysis: ReactNode;
  penalties: ReactNode;
  /** Incoterm (rule, named place, version) and the item's country of origin; review mode has its own lines. */
  deliveryTerms: ReactNode;
}

type ErrorOf = (...keys: string[]) => string | undefined;

function Row({ children }: { children: ReactNode }) {
  return <div className="form-row">{children}</div>;
}

interface Keyed<T> {
  key: number;
  line: T;
}

/** Rows the user can add and remove; each keeps its own typing while the others change. */
function useRows<T>(start: T[], blank: T) {
  const next = useRef(start.length);
  const [rows, setRows] = useState<Keyed<T>[]>(start.map((line, key) => ({ key, line })));
  return {
    rows,
    add: () => setRows((r) => [...r, { key: next.current++, line: blank }]),
    remove: (key: number) => setRows((r) => r.filter((row) => row.key !== key)),
    patch: (key: number, change: Partial<T>) =>
      setRows((r) =>
        r.map((row) => (row.key === key ? { ...row, line: { ...row.line, ...change } } : row))
      ),
  };
}

const blankCharge: ChargeDraftLine = { name: '', unitCost: '', unitBasis: 'WMT', currency: '' };
const blankPenalty: PenaltyDraftLine = {
  elements: '',
  unit: 'pct',
  freeLimit: '',
  step: '',
  ratePerStep: '',
  currency: '',
  rateBasis: 'dmt',
  rejectionLimit: '',
  proRata: 'false',
  cap: '',
};
const blankAnalysis: AnalysisDraftLine = { element: '', min: '', max: '', value: '' };

interface PricingRow extends PricingDraftLine {
  /** The metal reference id the line was matched to (or the user chose). */
  referenceId: string;
}
const blankPricing: PricingRow = {
  reference: '',
  referenceId: '',
  kind: 'final',
  payablePct: '',
  qpRule: 'first_n_business_days',
  qpN: '',
  qpOffset: '',
  qpMonth: '',
  qpEvent: '',
};

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="button" aria-label={label} onClick={onClick}>
      Remove
    </button>
  );
}

/** The counterparty of each contract kind: a vendor we buy from, or a customer we sell to. */
const PARTY = {
  purchase_contract: {
    label: 'Vendor',
    word: 'vendor',
    field: 'vendor',
    list: '/master-data/vendors',
    listName: 'Vendors',
    ours: 'Our contract number (the buyer\u2019s reference)',
    theirs: 'Their reference (the seller\u2019s contract number)',
  },
  sales_contract: {
    label: 'Customer',
    word: 'customer',
    field: 'customer',
    list: '/master-data/customers',
    listName: 'Customers',
    ours: 'Our contract number (the seller\u2019s, ours)',
    theirs: 'Their reference (the buyer\u2019s purchase order)',
  },
} as const;

/** The contract form of a contract draft (purchase or sales): every field the contract takes, prefilled from the draft. */
export function ContractFields({
  kind = 'purchase_contract',
  fields,
  options,
  error,
  render,
}: {
  /** Which contract the draft becomes; the counterparty follows from it. Purchase when not given. */
  kind?: ContractDocumentKind;
  fields: DraftFields;
  options: ConfirmOptions;
  error: ErrorOf;
  /** Review mode lays the parts out on tabs; without it they follow one another on one page. */
  render?: (parts: ContractParts) => ReactNode;
}) {
  const first = prefillFor(kind, fields);
  const party = PARTY[kind];
  const sales = kind === 'sales_contract';
  const match = sales ? (options.customerMatch ?? null) : options.vendorMatch;
  const partners = sales ? (options.customers ?? []) : options.vendors;
  const vendorName = fields[party.field]?.value ?? '';
  const material = pickByName(options.materials, fields.material?.value, (m) => m.name);

  const readCharges = parseChargeLines(fields.charges?.value);
  const readPricing = parsePricingLines(fields.pricingLines?.value);
  const readAnalysis = parseAnalysisLines(fields.contractualAnalysis?.value);
  const readPenalties = parsePenaltyLines(fields.penalties?.value);
  const charges = useRows<ChargeDraftLine>(readCharges.lines, blankCharge);
  const penalties = useRows<PenaltyDraftLine>(readPenalties.lines, blankPenalty);
  const analysis = useRows<AnalysisDraftLine>(readAnalysis.lines, blankAnalysis);
  const pricing = useRows<PricingRow>(
    readPricing.lines.length > 0
      ? readPricing.lines.map((line) => ({
          ...line,
          referenceId: pickByName(options.references, line.reference, (r) => r.name)?.id ?? '',
        }))
      : [blankPricing],
    blankPricing
  );
  const metalOf = (referenceId: string) =>
    options.references.find((r) => r.id === referenceId)?.metal ?? '';
  const missingFinal = metalsWithoutFinal(
    pricing.rows.map((r) => ({ metal: metalOf(r.line.referenceId), kind: r.line.kind }))
  );
  const unreadable = [
    ...readCharges.unreadable,
    ...readPenalties.unreadable,
    ...readPricing.unreadable,
    ...readAnalysis.unreadable,
  ];

  const vendor = (
    <>
      <Select
        label={party.label}
        name="partnerId"
        defaultValue={match?.status === 'matched' ? match.partner.id : ''}
        error={error('partnerId')}
        options={partners.map((p) => ({ value: p.id, label: `${p.number} · ${p.name}` }))}
      />
      {match?.status === 'matched' && (
        <p className="draft__meta">
          {match.partner.name} is the {party.word} Laimon linked to “{vendorName}”.
        </p>
      )}
      {match?.status === 'ambiguous' && (
        <p className="draft__meta">
          “{vendorName}” fits several {party.word}s (
          {match.candidates.map((p) => p.name).join(', ')}). Choose one.
        </p>
      )}
      {match?.status === 'proposed' && (
        <p className="draft__meta">
          “{vendorName}” is not a {party.word} yet. Add it under{' '}
          <Link to={party.list}>{party.listName}</Link> and reload this page, or choose another.
        </p>
      )}
    </>
  );
  const notices = (
    <>
      {unreadable.length > 0 && (
        <ul className="field__error" role="alert" aria-label="Lines that could not be read">
          {unreadable.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
    </>
  );
  const refs = (
    <>
      <Field
        label={party.ours}
        name="ourReference"
        defaultValue={first.ourReference}
        error={error('ourReference')}
      />
      <Field
        label={party.theirs}
        name="externalNumber"
        defaultValue={first.externalNumber}
        error={error('externalNumber')}
      />
      <Field
        label="Their own reference on their documents (optional)"
        name="counterpartyReference"
        error={error('counterpartyReference')}
      />
    </>
  );
  const dates = (
    <>
      <Field
        label="Start date"
        name="startDate"
        type="date"
        defaultValue={first.startDate}
        error={error('startDate')}
      />
      <Field
        label="End date"
        name="endDate"
        type="date"
        defaultValue={first.endDate}
        error={error('endDate')}
      />
      <Field
        label="Delivery date"
        name="deliveryDate"
        type="date"
        defaultValue={first.deliveryDate}
        error={error('deliveryDate')}
      />
    </>
  );
  const months = (
    <>
      <Field
        label="Expected delivery month (YYYY-MM)"
        name="expectedDeliveryMonth"
        defaultValue={first.expectedDeliveryMonth}
        error={error('expectedDeliveryMonth')}
      />
      <Field
        label="Expected shipment month (YYYY-MM)"
        name="expectedShipmentMonth"
        defaultValue={first.expectedShipmentMonth}
        error={error('expectedShipmentMonth')}
      />
    </>
  );
  const currencySelect = (
    <Select
      label="Currency"
      name="currency"
      defaultValue={first.currency || 'USD'}
      error={error('currency')}
      options={currencyOptions.map((c) => ({ value: c.value, label: c.value }))}
    />
  );
  const provisional = (
    <>
      <Field
        label="Provisional %"
        name="provisionalPct"
        defaultValue={first.provisionalPct}
        error={error('provisionalPct')}
      />
      <Field
        label="Payment days, provisional invoice"
        name="paymentDaysProvisional"
        defaultValue={first.paymentDaysProvisional}
        error={error('paymentDaysProvisional')}
      />
      <Field
        label="Payment days, final invoice"
        name="paymentDaysFinal"
        defaultValue={first.paymentDaysFinal}
        error={error('paymentDaysFinal')}
      />
    </>
  );
  const paymentTerms = fields.paymentTerms?.value ? (
    <p className="muted">Payment terms as printed: {fields.paymentTerms.value}</p>
  ) : null;
  const costs = (
    <>
      <Field label="Fixed costs" name="fixedCosts" error={error('fixedCosts')} />
      <Field
        label="Freight reimbursement"
        name="freightReimbursement"
        error={error('freightReimbursement')}
      />
    </>
  );
  const material_ = (
    <Select
      label="Material"
      name="materialId"
      defaultValue={material?.id ?? ''}
      error={error('materialId', 'items.0.materialId')}
      options={options.materials.map((m) => ({ value: m.id, label: `${m.code} · ${m.name}` }))}
    />
  );
  const quantityRow = (
    <>
      <Field
        label="Quantity"
        name="quantity"
        defaultValue={first.quantity}
        error={error('quantity', 'items.0.quantity')}
      />
      <Select
        label="Unit"
        name="unit"
        defaultValue={first.unit}
        error={error('unit', 'items.0.unit')}
        options={units.map((u) => ({ value: u, label: u }))}
      />
      <Select
        label="Quantity basis"
        name="quantityBasis"
        defaultValue={first.quantityBasis}
        error={error('items.0.quantityBasis')}
        options={quantityBases.map((b) => ({ value: b, label: quantityBasisLabels[b] }))}
      />
      <Field
        label="Element of the contained metal"
        name="quantityBasisElement"
        defaultValue={first.quantityBasisElement}
        error={error('items.0.quantityBasisElement')}
      />
    </>
  );
  const toleranceRow = (
    <>
      <Field
        label="Tolerance %"
        name="tolerancePct"
        defaultValue={first.tolerancePct}
        error={error('tolerancePct', 'items.0.tolerancePct')}
      />
      <Select
        label="Tolerance option holder"
        name="toleranceOption"
        defaultValue={first.toleranceOption}
        error={error('items.0.toleranceOption')}
        options={toleranceHolders.map((h) => ({ value: h, label: toleranceHolderLabels[h] }))}
      />
    </>
  );
  const chargesBlock = (
    <>
      <p className="muted">
        Per unit of the basis (WMT, DMT or lb of a payable metal), in the contract currency. A
        negative cost is deducted from the value, a positive one added to it.
      </p>
      {charges.rows.map(({ key, line }, n) => (
        <Row key={key}>
          <Field
            label="Charge name"
            name={`charge.${n}.name`}
            defaultValue={line.name}
            error={error(`charges.${n}.name`)}
          />
          <Field
            label="Unit cost"
            name={`charge.${n}.unitCost`}
            defaultValue={line.unitCost}
            error={error(`charges.${n}.unitCost`)}
          />
          <Field
            label="Unit basis"
            name={`charge.${n}.unitBasis`}
            defaultValue={line.unitBasis}
            error={error(`charges.${n}.unitBasis`)}
          />
          <Field
            label="Charge currency"
            name={`charge.${n}.currency`}
            defaultValue={line.currency}
            error={error(`charges.${n}.currency`)}
          />
          <RemoveButton label={`Remove charge ${n + 1}`} onClick={() => charges.remove(key)} />
        </Row>
      ))}
      <button type="button" className="button" onClick={charges.add}>
        Add charge
      </button>
    </>
  );
  const penaltiesBlock = (
    <>
      <p className="muted">
        Nothing is charged up to the free limit, then the rate for every step above it, in the
        contract currency. Leave the rows out when the contract has no penalty clause.
      </p>
      {penalties.rows.map(({ key, line }, n) => (
        <Row key={key}>
          {(
            [
              ['elements', 'Penalty element'],
              ['unit', 'Penalty unit (pct, ppm or g_per_dmt)'],
              ['freeLimit', 'Free limit'],
              ['step', 'Step'],
              ['ratePerStep', 'Rate per step'],
              ['currency', 'Penalty currency'],
              ['rateBasis', 'Rate basis (dmt or wmt)'],
              ['rejectionLimit', 'Rejection limit'],
              ['proRata', 'Pro rata (true or false)'],
              ['cap', 'Penalty cap'],
            ] as const
          ).map(([field, label]) => (
            <Field
              key={field}
              label={label}
              name={`penalty.${n}.${field}`}
              defaultValue={line[field]}
              error={error(`penalties.${n}.${field}`)}
            />
          ))}
          <RemoveButton label={`Remove penalty ${n + 1}`} onClick={() => penalties.remove(key)} />
        </Row>
      ))}
      <button type="button" className="button" onClick={penalties.add}>
        Add penalty
      </button>
    </>
  );
  const pricingBlock = (
    <>
      {fields.priceBasis?.value && (
        <p className="muted">The contract prices: {fields.priceBasis.value}</p>
      )}
      <p className="muted">
        Each metal needs a final pricing line; a provisional line (it prices the provisional
        invoice) is optional.
      </p>
      {(error('pricing', 'items.0.pricing') || missingFinal.length > 0) && (
        <p className="field__error" role="alert">
          {error('pricing', 'items.0.pricing') ?? finalLineMessage(missingFinal)}
        </p>
      )}
      {pricing.rows.map(({ key, line }, n) => (
        <Row key={key}>
          <input type="hidden" name={`pricing.${n}.metal`} value={metalOf(line.referenceId)} />
          <Select
            label="Metal reference"
            name={`pricing.${n}.metalReferenceId`}
            defaultValue={line.referenceId}
            onChange={(referenceId) => pricing.patch(key, { referenceId })}
            error={error(`items.0.pricing.${n}.metalReferenceId`)}
            options={options.references.map((r) => ({
              value: r.id,
              label: `${r.metal} · ${r.name}`,
            }))}
          />
          <Select
            label="Kind"
            name={`pricing.${n}.kind`}
            defaultValue={line.kind}
            onChange={(kind) =>
              pricing.patch(key, { kind: kind === 'provisional' ? 'provisional' : 'final' })
            }
            error={error(`items.0.pricing.${n}.kind`)}
            options={pricingKinds.map((k) => ({ value: k, label: pricingKindLabels[k] }))}
          />
          <Field
            label="Payable %"
            name={`pricing.${n}.payablePct`}
            defaultValue={line.payablePct}
            error={error(`items.0.pricing.${n}.payablePct`)}
          />
          <Select
            label="Quotational period"
            name={`pricing.${n}.qpRule`}
            defaultValue={line.qpRule}
            error={error(`items.0.pricing.${n}.qpRule`)}
            options={qpRules.map((r) => ({ value: r, label: qpRuleLabels[r] }))}
          />
          <Field
            label="Days (n)"
            name={`pricing.${n}.qpN`}
            defaultValue={line.qpN}
            error={error(`items.0.pricing.${n}.qpN`)}
          />
          <Field
            label="Months after (M+)"
            name={`pricing.${n}.qpOffset`}
            defaultValue={line.qpOffset}
            error={error(`items.0.pricing.${n}.qpOffset`)}
          />
          <Field
            label="Month (YYYY-MM)"
            name={`pricing.${n}.qpMonth`}
            defaultValue={line.qpMonth}
            error={error(`items.0.pricing.${n}.qpMonth`)}
          />
          <Select
            label="Month follows event"
            name={`pricing.${n}.qpEvent`}
            defaultValue={line.qpEvent}
            error={error(`items.0.pricing.${n}.qpEvent`)}
            options={qpEvents.map((e) => ({ value: e, label: qpEventLabels[e] }))}
          />
          <RemoveButton
            label={`Remove pricing line ${n + 1}`}
            onClick={() => pricing.remove(key)}
          />
        </Row>
      ))}
      <button type="button" className="button" onClick={pricing.add}>
        Add pricing line
      </button>
    </>
  );
  const analysisBlock = (
    <>
      <p className="muted">
        The contract’s limits per element, in %, laid over the material’s typical analysis. Moisture
        is H2O.
      </p>
      {analysis.rows.map(({ key, line }, n) => (
        <Row key={key}>
          <Field
            label="Element"
            name={`analysis.${n}.element`}
            defaultValue={line.element}
            error={error(`analysis.${n}.element`)}
          />
          <Field
            label="Minimum %"
            name={`analysis.${n}.min`}
            defaultValue={line.min}
            error={error(`analysis.${n}.min`)}
          />
          <Field
            label="Maximum %"
            name={`analysis.${n}.max`}
            defaultValue={line.max}
            error={error(`analysis.${n}.max`)}
          />
          <Field
            label="Value %"
            name={`analysis.${n}.value`}
            defaultValue={line.value}
            error={error(`analysis.${n}.value`)}
          />
          <RemoveButton
            label={`Remove analysis line ${n + 1}`}
            onClick={() => analysis.remove(key)}
          />
        </Row>
      ))}
      <button type="button" className="button" onClick={analysis.add}>
        Add analysis line
      </button>
    </>
  );

  // A value the document does not state stays empty ("Not set"), never a default. Review mode has its
  // own lines for these, so they are only built for the one-page form.
  const deliveryTerms = render ? null : (
    <>
      <Row>
        <Select
          label="Incoterms rule"
          name="incoterm"
          defaultValue={first.incoterm ?? ''}
          error={error('incoterm')}
          options={[
            { value: '', label: 'Not set' },
            ...incotermRules.map((r) => ({ value: r, label: r })),
          ]}
        />
        <Field
          label="Named place (as printed)"
          name="incotermPlace"
          defaultValue={first.incotermPlace}
          error={error('incotermPlace')}
        />
        <Select
          label="Incoterms version"
          name="incotermVersion"
          defaultValue={first.incotermVersion ?? ''}
          error={error('incotermVersion')}
          options={[
            { value: '', label: 'Not set' },
            ...incotermVersions.map((x) => ({ value: x, label: x })),
          ]}
        />
      </Row>
      <Row>
        <Select
          label="Country of origin"
          name="originCountry"
          defaultValue={first.originCountry ?? ''}
          error={error('originCountry', 'items.0.originCountry')}
          options={[{ value: '', label: 'Not set' }, ...countryOptions(first.originCountry)]}
        />
        <Field
          label="Origin as printed"
          name="originText"
          defaultValue={first.originText}
          error={error('originText', 'items.0.originText')}
        />
      </Row>
    </>
  );

  const parts: ContractParts = {
    vendor,
    notices,
    refs,
    dates,
    months,
    currency: currencySelect,
    provisional,
    paymentTerms,
    costs,
    material: material_,
    quantity: quantityRow,
    tolerance: toleranceRow,
    charges: chargesBlock,
    pricing: pricingBlock,
    analysis: analysisBlock,
    penalties: penaltiesBlock,
    deliveryTerms,
  };
  if (render) return <>{render(parts)}</>;
  return (
    <>
      {parts.vendor}
      {parts.notices}
      <Row>{parts.refs}</Row>
      <Row>{parts.dates}</Row>
      <Row>
        {parts.months}
        {parts.currency}
      </Row>
      <Row>{parts.provisional}</Row>
      {parts.paymentTerms}
      <Row>{parts.costs}</Row>
      <h3>Delivery terms and origin</h3>
      {parts.deliveryTerms}
      <h3>Item</h3>
      {parts.material}
      <Row>{parts.quantity}</Row>
      <Row>{parts.tolerance}</Row>
      <h3>Charges</h3>
      {parts.charges}
      <h3>Pricing</h3>
      {parts.pricing}
      <h3>Contractual analysis</h3>
      {parts.analysis}
      <h3>Impurity penalties</h3>
      {parts.penalties}
    </>
  );
}
