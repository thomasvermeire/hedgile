import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { ReferenceOption } from '../contracts/route';
import { qpRuleLabels, qpRules } from '../contracts/contracts';
import { currencyOptions } from '../currencies/currencies';
import { Select, useTestMode } from '../deliveries/ProcessPages';
import type { LinkResult } from '../linking/linking';
import type { Material } from '../master-data/materials';
import type { Partner } from '../partners/partners';
import type { QualityStage } from '../quality/stages';
import { Field } from '../ui/Field';
import { PostingDateField } from '../ui/PostingDateField';
import { units } from '../units/units';
import { LINE_ROWS, pickByName, prefillFor, type DocumentKind } from './confirm-form';
import type { DraftFields } from './kinds';

/** How the vendor of a contract draft matches master data (the answer of POST /laimon/partner-match). */
export type VendorMatch =
  | { status: 'matched'; partner: Partner }
  | { status: 'ambiguous'; candidates: Partner[] }
  | { status: 'proposed' };

/** What the selects of the confirm forms are fed with (existing APIs, loaded with the draft). */
export interface ConfirmOptions {
  vendors: Partner[];
  vendorMatch: VendorMatch | null;
  materials: Material[];
  references: ReferenceOption[];
  stages: QualityStage[];
}

export const emptyOptions: ConfirmOptions = {
  vendors: [],
  vendorMatch: null,
  materials: [],
  references: [],
  stages: [],
};

type Errors = Partial<Record<string, string>>;

interface Props {
  kind: DocumentKind;
  fields: DraftFields;
  links: LinkResult | null;
  options: ConfirmOptions;
  errors: Errors;
  hasFile: boolean;
}

function Row({ children }: { children: ReactNode }) {
  return <div className="form-row">{children}</div>;
}

/** The contract, delivery and (final invoice) provisional invoice: proposed and preselected, or asked. */
function LinkSelects({
  kind,
  links,
  error,
}: {
  kind: DocumentKind;
  links: LinkResult;
  error: (...keys: string[]) => string | undefined;
}) {
  const proposed = links.status === 'proposed';
  const contracts = proposed
    ? [links.contract]
    : [...links.openContracts, ...(links.contract ? [links.contract] : [])].filter(
        (c, i, all) => all.findIndex((o) => o.id === c.id) === i
      );
  const deliveries = proposed
    ? links.delivery
      ? [links.delivery]
      : []
    : [...links.openDeliveries, ...(links.delivery ? [links.delivery] : [])].filter(
        (d, i, all) => all.findIndex((o) => o.id === d.id) === i
      );
  const provisionals = proposed
    ? links.settles
      ? [links.settles]
      : []
    : links.openProvisionalInvoices;
  const startContract = links.contract?.id ?? '';
  const [contractId, setContractId] = useState(startContract);
  const deliveriesHere = deliveries.filter((d) => !contractId || d.contractId === contractId);
  const provisionalsHere = provisionals.filter((p) => !contractId || p.contractId === contractId);
  const delivery = links.delivery?.id ?? '';
  const settles = proposed ? (links.settles?.id ?? '') : '';
  return (
    <>
      <Select
        label="Contract"
        name="contractId"
        defaultValue={startContract}
        error={error('contractId')}
        onChange={setContractId}
        options={contracts.map((c) => ({
          value: c.id,
          label: `${c.number} · ${c.partnerName}${c.externalNumber ? ` · ${c.externalNumber}` : ''}`,
        }))}
      />
      <Select
        key={`delivery-${contractId}`}
        label="Delivery"
        name="deliveryId"
        defaultValue={deliveriesHere.some((d) => d.id === delivery) ? delivery : ''}
        error={error('deliveryId')}
        options={deliveriesHere.map((d) => ({
          value: d.id,
          label: `${d.number} · ${d.contractNumber} · ${d.deliveryDate}`,
        }))}
      />
      {kind === 'final_invoice' && (
        <Select
          key={`settles-${contractId}`}
          label="Provisional invoice it settles"
          name="settlesInvoiceId"
          defaultValue={provisionalsHere.some((p) => p.id === settles) ? settles : ''}
          error={error('settlesInvoiceId')}
          options={provisionalsHere.map((p) => ({
            value: p.id,
            label: `${p.number}${p.externalNumber ? ` · ${p.externalNumber}` : ''} · ${p.amountDue} ${p.currency}`,
          }))}
        />
      )}
    </>
  );
}

function ContractFields({
  fields,
  options,
  error,
}: {
  fields: DraftFields;
  options: ConfirmOptions;
  error: (...keys: string[]) => string | undefined;
}) {
  const first = prefillFor('purchase_contract', fields);
  const match = options.vendorMatch;
  const vendorName = fields.vendor?.value ?? '';
  const material = pickByName(options.materials, fields.material?.value, (m) => m.name);
  return (
    <>
      <Select
        label="Vendor"
        name="partnerId"
        defaultValue={match?.status === 'matched' ? match.partner.id : ''}
        error={error('partnerId')}
        options={options.vendors.map((p) => ({ value: p.id, label: `${p.number} · ${p.name}` }))}
      />
      {match?.status === 'matched' && (
        <p className="draft__meta">
          {match.partner.name} is the vendor Laimon linked to “{vendorName}”.
        </p>
      )}
      {match?.status === 'ambiguous' && (
        <p className="draft__meta">
          “{vendorName}” fits several vendors ({match.candidates.map((p) => p.name).join(', ')}).
          Choose one.
        </p>
      )}
      {match?.status === 'proposed' && (
        <p className="draft__meta">
          “{vendorName}” is not a vendor yet. Add it under{' '}
          <Link to="/master-data/vendors">Vendors</Link> and reload this page, or choose another.
        </p>
      )}
      <Field
        label="Contract number (the vendor’s)"
        name="externalNumber"
        defaultValue={first.externalNumber}
        error={error('externalNumber')}
      />
      <Field
        label="Their reference"
        name="counterpartyReference"
        error={error('counterpartyReference')}
      />
      <Row>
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
      </Row>
      <Select
        label="Currency"
        name="currency"
        defaultValue={first.currency || 'USD'}
        error={error('currency')}
        options={currencyOptions.map((c) => ({ value: c.value, label: c.value }))}
      />
      <Row>
        <Field label="Provisional %" name="provisionalPct" error={error('provisionalPct')} />
        <Field label="Fixed costs" name="fixedCosts" error={error('fixedCosts')} />
        <Field
          label="Freight reimbursement"
          name="freightReimbursement"
          error={error('freightReimbursement')}
        />
      </Row>
      <h3>Item</h3>
      <Select
        label="Material"
        name="materialId"
        defaultValue={material?.id ?? ''}
        error={error('materialId', 'items.0.materialId')}
        options={options.materials.map((m) => ({ value: m.id, label: `${m.code} · ${m.name}` }))}
      />
      <Row>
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
        <Field
          label="Tolerance %"
          name="tolerancePct"
          error={error('tolerancePct', 'items.0.tolerancePct')}
        />
      </Row>
      <h3>Pricing</h3>
      {fields.priceBasis?.value && (
        <p className="muted">The contract prices: {fields.priceBasis.value}</p>
      )}
      {error('items.0.pricing') && <p className="field__error">{error('items.0.pricing')}</p>}
      {Array.from({ length: LINE_ROWS }, (_, n) => (
        <Row key={n}>
          <Select
            label="Metal reference"
            name={`pricing.${n}.metalReferenceId`}
            error={error(`items.0.pricing.${n}.metalReferenceId`)}
            options={options.references.map((r) => ({
              value: r.id,
              label: `${r.metal} · ${r.name}`,
            }))}
          />
          <Field
            label="Payable %"
            name={`pricing.${n}.payablePct`}
            error={error(`items.0.pricing.${n}.payablePct`)}
          />
          <Select
            label="Quotational period"
            name={`pricing.${n}.qpRule`}
            error={error(`items.0.pricing.${n}.qpRule`)}
            options={qpRules.map((r) => ({ value: r, label: qpRuleLabels[r] }))}
          />
          <Field
            label="Days (n)"
            name={`pricing.${n}.qpN`}
            error={error(`items.0.pricing.${n}.qpN`)}
          />
          <Field
            label="Months after (M+)"
            name={`pricing.${n}.qpOffset`}
            error={error(`items.0.pricing.${n}.qpOffset`)}
          />
          <Field
            label="Month (YYYY-MM)"
            name={`pricing.${n}.qpMonth`}
            error={error(`items.0.pricing.${n}.qpMonth`)}
          />
        </Row>
      ))}
    </>
  );
}

function InvoiceFields({
  kind,
  fields,
  links,
  error,
}: {
  kind: 'proforma_invoice' | 'final_invoice';
  fields: DraftFields;
  links: LinkResult | null;
  error: (...keys: string[]) => string | undefined;
}) {
  const first = prefillFor(kind, fields);
  return (
    <>
      {links && <LinkSelects kind={kind} links={links} error={error} />}
      <Field
        label="Invoice number"
        name="externalNumber"
        defaultValue={first.externalNumber}
        error={error('externalNumber')}
      />
      <Row>
        <Field
          label="Invoice date"
          name="invoiceDate"
          type="date"
          defaultValue={first.invoiceDate}
          error={error('invoiceDate')}
        />
        <Select
          label="Currency"
          name="currency"
          defaultValue={first.currency}
          error={error('currency')}
          options={currencyOptions.map((c) => ({ value: c.value, label: c.value }))}
        />
        {kind === 'proforma_invoice' && (
          <Field
            label="Invoiced % (of the contract value)"
            name="invoicedPct"
            defaultValue={first.invoicedPct}
            error={error('invoicedPct')}
          />
        )}
      </Row>
      <Row>
        <Field label="Wet weight (NWW, kg)" name="nww" error={error('nww')} />
        <Field label="Dry weight (NDW, kg)" name="ndw" error={error('ndw')} />
        <Field label="Fixed costs" name="fixedCosts" error={error('fixedCosts')} />
        <Field
          label="Freight reimbursement"
          name="freightReimbursement"
          error={error('freightReimbursement')}
        />
      </Row>
      <h3>Metal lines</h3>
      <p className="muted">
        The invoice is worked out from these lines; Hedgile then compares its totals with what the
        document says.
      </p>
      {error('lines') && <p className="field__error">{error('lines')}</p>}
      {Array.from({ length: LINE_ROWS }, (_, n) => (
        <Row key={n}>
          <Field label="Metal" name={`line.${n}.element`} error={error(`lines.${n}.element`)} />
          <Field label="Assay %" name={`line.${n}.assayPct`} error={error(`lines.${n}.assayPct`)} />
          <Field
            label="Payable %"
            name={`line.${n}.payablePct`}
            error={error(`lines.${n}.payablePct`)}
          />
          <Field
            label="Price per mt"
            name={`line.${n}.metalPrice`}
            defaultValue={n === 0 ? first.metalPrice : undefined}
            error={error(`lines.${n}.metalPrice`)}
          />
        </Row>
      ))}
    </>
  );
}

function CertificateFields({
  kind,
  fields,
  links,
  options,
  error,
}: {
  kind: 'certificate_of_inspection' | 'certificate_of_analysis';
  fields: DraftFields;
  links: LinkResult | null;
  options: ConfirmOptions;
  error: (...keys: string[]) => string | undefined;
}) {
  const first = prefillFor(kind, fields);
  return (
    <>
      {links && <LinkSelects kind={kind} links={links} error={error} />}
      <Row>
        <Field
          label="Certificate number"
          name="certificateNumber"
          defaultValue={first.certificateNumber}
          error={error('certificateNumber')}
        />
        <Field
          label="Inspection number"
          name="inspectionNumber"
          defaultValue={first.inspectionNumber}
          error={error('inspectionNumber')}
        />
      </Row>
      <Row>
        <Field label="Issuer or inspector" name="issuer" error={error('issuer')} />
        <Field label="Issued on" name="issuedDate" type="date" error={error('issuedDate')} />
        <Field
          label="Inspected on"
          name="inspectionDate"
          type="date"
          error={error('inspectionDate')}
        />
      </Row>
      {kind === 'certificate_of_analysis' && (
        <>
          <Select
            label="Quality stage of this analysis"
            name="stageId"
            error={error('stageId')}
            options={options.stages.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }))}
          />
          <div className="field">
            <label htmlFor="confirm-lots">Assays per lot (one lot per line)</label>
            <textarea
              id="confirm-lots"
              name="lots"
              rows={6}
              defaultValue={first.lots}
              aria-invalid={error('lots') ? true : undefined}
            />
            {error('lots') && <p className="field__error">{error('lots')}</p>}
          </div>
        </>
      )}
    </>
  );
}

/** The error keys each form shows next to a field; any other error is listed above the form. */
export const placed: Record<DocumentKind, RegExp> = {
  purchase_contract:
    /^(partnerId|externalNumber|counterpartyReference|startDate|endDate|deliveryDate|currency|provisionalPct|fixedCosts|freightReimbursement|postingDate|items\.0\.(materialId|quantity|unit|tolerancePct|pricing(\.\d+\.(metalReferenceId|payablePct|qpRule|qpN|qpOffset|qpMonth))?))$/,
  proforma_invoice:
    /^(contractId|deliveryId|externalNumber|invoiceDate|currency|invoicedPct|nww|ndw|fixedCosts|freightReimbursement|postingDate|lines(\.\d+\.(element|assayPct|payablePct|metalPrice))?)$/,
  final_invoice:
    /^(contractId|deliveryId|settlesInvoiceId|externalNumber|invoiceDate|currency|nww|ndw|fixedCosts|freightReimbursement|postingDate|lines(\.\d+\.(element|assayPct|payablePct|metalPrice))?)$/,
  certificate_of_inspection:
    /^(contractId|deliveryId|certificateNumber|inspectionNumber|issuer|issuedDate|inspectionDate|postingDate)$/,
  certificate_of_analysis:
    /^(contractId|deliveryId|certificateNumber|inspectionNumber|issuer|issuedDate|inspectionDate|stageId|lots|postingDate)$/,
};

/** The confirm form of a document draft: prefilled from what was read, every field editable. */
export function ConfirmDocumentFields({ kind, fields, links, options, errors, hasFile }: Props) {
  const testMode = useTestMode();
  const error = (...keys: string[]): string | undefined =>
    keys.map((key) => errors[key]).find(Boolean);
  let body: ReactNode;
  if (kind === 'purchase_contract') {
    body = <ContractFields fields={fields} options={options} error={error} />;
  } else if (kind === 'proforma_invoice' || kind === 'final_invoice') {
    body = <InvoiceFields kind={kind} fields={fields} links={links} error={error} />;
  } else {
    body = (
      <CertificateFields
        kind={kind}
        fields={fields}
        links={links}
        options={options}
        error={error}
      />
    );
  }
  const posting = <PostingDateField testMode={testMode} error={error('postingDate')} />;
  const unplaced = Object.entries(errors).filter(
    ([key, message]) => message && !placed[kind].test(key) && key !== 'form' && key !== 'file'
  );
  return (
    <section className="confirm" aria-label="Confirm this document">
      <h2>Confirm</h2>
      <p className="muted">
        Check and correct every field. Hedgile creates the record from what is below, not from what
        was read.
      </p>
      {!hasFile && (
        <p className="notice" role="status">
          Attach the PDF first: a record is created together with its document, so Confirm waits for
          the PDF.
        </p>
      )}
      {unplaced.length > 0 && (
        <ul className="field__error" role="alert">
          {unplaced.map(([key, message]) => (
            <li key={key}>
              {key}: {message}
            </li>
          ))}
        </ul>
      )}
      <input type="hidden" name="kind" value={kind} />
      {body}
      {posting}
    </section>
  );
}
