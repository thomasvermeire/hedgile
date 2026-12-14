import { useState, type ReactNode } from 'react';
import type { ReferenceOption } from '../contracts/route';
import { currencyOptions } from '../currencies/currencies';
import { Select, useTestMode } from '../deliveries/ProcessPages';
import type { LinkResult } from '../linking/linking';
import type { Material } from '../master-data/materials';
import type { Partner } from '../partners/partners';
import type { QualityStage } from '../quality/stages';
import { Field } from '../ui/Field';
import { PostingDateField } from '../ui/PostingDateField';
import { ContractFields } from './ContractDraftFields';
import { isContractKind, LINE_ROWS, prefillFor, type DocumentKind } from './confirm-form';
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
  /** A sales contract draft's counterparties and how its customer matches master data. */
  customers?: Partner[];
  customerMatch?: VendorMatch | null;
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

function InvoiceFields({
  kind,
  fields,
  links,
  error,
}: {
  kind: 'proforma_invoice' | 'provisional_invoice' | 'final_invoice';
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
        {kind !== 'final_invoice' && (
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
/** The error keys of the contract confirm form (purchase and sales contract drafts). */
const CONTRACT_PLACED =
  /^(partnerId|externalNumber|ourReference|counterpartyReference|startDate|endDate|deliveryDate|contractType|expectedDeliveryMonth|expectedShipmentMonth|incoterm|incotermPlace|incotermVersion|currency|provisionalPct|paymentDaysProvisional|paymentDaysFinal|fixedCosts|freightReimbursement|freightReimbursementCap|postingDate|pricing|items\.0\.(materialId|quantity|unit|tolerancePct|toleranceOption|originCountry|originText|quantityBasis|quantityBasisElement|pricing(\.\d+\.(metalReferenceId|kind|payablePct|qpRule|qpN|qpOffset|qpMonth|qpEvent))?)|charges\.\d+\.(name|unitCost|unitBasis|currency)|analysis\.\d+\.(element|min|max)|containerLimits(\.\d+\.(containerType|maxWmt))?)$/;

export const placed: Record<DocumentKind, RegExp> = {
  purchase_contract: CONTRACT_PLACED,
  sales_contract: CONTRACT_PLACED,
  proforma_invoice:
    /^(contractId|deliveryId|externalNumber|invoiceDate|currency|invoicedPct|nww|ndw|fixedCosts|freightReimbursement|postingDate|lines(\.\d+\.(element|assayPct|payablePct|metalPrice))?)$/,
  provisional_invoice:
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
  if (isContractKind(kind)) {
    body = <ContractFields kind={kind} fields={fields} options={options} error={error} />;
  } else if (
    kind === 'proforma_invoice' ||
    kind === 'provisional_invoice' ||
    kind === 'final_invoice'
  ) {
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
