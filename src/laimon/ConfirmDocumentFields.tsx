import { useState, type ReactNode } from 'react';
import type { ReferenceOption } from '../contracts/route';
import { currencyOptions } from '../currencies/currencies';
import type { CallOff } from '../deliveries/deliveries';
import { Select, useTestMode } from '../deliveries/ProcessPages';
import type { LinkResult } from '../linking/linking';
import { shipmentMatchText } from '../deliveries/references';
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
  /** The call-offs a delivery created on confirm can hang under (provisional invoice). */
  callOffs?: CallOff[];
}

export const emptyOptions: ConfirmOptions = {
  vendors: [],
  vendorMatch: null,
  materials: [],
  references: [],
  stages: [],
  callOffs: [],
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

/**
 * Which delivery the shipment references printed on the invoice point to: the proposed one and the field
 * that matched, or why the person chooses (none or several deliveries share them). Nothing when the
 * invoice prints no B/L number, shipment number or vessel.
 */
function ShipmentMatchNote({ links }: { links: LinkResult | null }) {
  if (!links?.shipment) return null;
  const proposedId = links.status === 'proposed' ? (links.delivery?.id ?? null) : null;
  return (
    <p className={proposedId ? 'muted' : 'notice'} role="status" data-testid="shipment-match">
      {shipmentMatchText(links.shipment, proposedId)}
    </p>
  );
}

/** With printed references that fit no delivery or several, nothing is preselected: the person chooses. */
const personChooses = (links: LinkResult | null) =>
  links?.status === 'ask' && Boolean(links.shipment);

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
      <ShipmentMatchNote links={links} />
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

/** How a provisional invoice is linked to a delivery: an existing one, a new one, or (chosen) none. */
export type DeliveryChoice = 'existing' | 'new' | 'none';

/** The choice the form starts with: never "none" (the person must choose to leave it unlinked). */
export function startChoice(deliveriesOffered: number, proposedDelivery: boolean): DeliveryChoice {
  return proposedDelivery || deliveriesOffered > 0 ? 'existing' : 'new';
}

/**
 * The provisional invoice confirm form (story 6b1d7e71): the contract, then the delivery the invoice is
 * for (pick one of the contract, create one that takes its declared figures from the invoice, or none),
 * then the header. The printed weights, metal lines, charges and totals are stored from the draft.
 */
function ProvisionalInvoiceFields({
  fields,
  links,
  callOffs,
  error,
}: {
  fields: DraftFields;
  links: LinkResult | null;
  callOffs: CallOff[];
  error: (...keys: string[]) => string | undefined;
}) {
  const first = prefillFor('provisional_invoice', fields);
  const proposed = links?.status === 'proposed';
  const contracts = !links
    ? []
    : links.status === 'proposed'
      ? [links.contract]
      : [...links.openContracts, ...(links.contract ? [links.contract] : [])].filter(
          (c, i, all) => all.findIndex((o) => o.id === c.id) === i
        );
  const deliveries = !links
    ? []
    : links.status === 'proposed'
      ? links.delivery
        ? [links.delivery]
        : []
      : [...links.openDeliveries, ...(links.delivery ? [links.delivery] : [])].filter(
          (d, i, all) => all.findIndex((o) => o.id === d.id) === i
        );
  const startContract = links?.contract?.id ?? '';
  const [contractId, setContractId] = useState(startContract);
  const deliveriesHere = deliveries.filter((d) => !contractId || d.contractId === contractId);
  const callOffsHere = callOffs.filter((o) => o.contractId === contractId);
  const [choice, setChoice] = useState<DeliveryChoice>(
    startChoice(deliveriesHere.length, Boolean(proposed && links?.delivery))
  );
  const proposedDelivery = links?.delivery?.id ?? '';
  const choices: { value: DeliveryChoice; label: string }[] = [
    { value: 'existing', label: 'A delivery of this contract' },
    { value: 'new', label: 'A new delivery (its declared figures come from this invoice)' },
    { value: 'none', label: 'No delivery for now' },
  ];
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
      <fieldset className="field">
        <legend>Delivery this invoice is for</legend>
        {choices.map((c) => (
          <label key={c.value} className="radio">
            <input
              type="radio"
              name="deliveryChoice"
              value={c.value}
              checked={choice === c.value}
              onChange={() => setChoice(c.value)}
            />{' '}
            {c.label}
          </label>
        ))}
        {error('deliveryChoice') && <p className="field__error">{error('deliveryChoice')}</p>}
      </fieldset>
      {choice === 'existing' && (
        <>
          <Select
            key={`delivery-${contractId}`}
            label="Delivery"
            name="deliveryId"
            defaultValue={
              deliveriesHere.some((d) => d.id === proposedDelivery)
                ? proposedDelivery
                : deliveriesHere.length === 1 && !personChooses(links)
                  ? (deliveriesHere[0]?.id ?? '')
                  : ''
            }
            error={error('deliveryId')}
            options={deliveriesHere.map((d) => ({
              value: d.id,
              label: `${d.number} · ${d.contractNumber} · ${d.deliveryDate}`,
            }))}
          />
          <ShipmentMatchNote links={links} />
          <p className="muted">
            A delivery without declared figures takes them from this invoice; one that already has
            them keeps its own. Shipment references the delivery does not have yet are taken from
            the invoice.
          </p>
        </>
      )}
      {choice === 'new' && (
        <>
          <Row>
            <Select
              key={`calloff-${contractId}`}
              label="Call-off"
              name="callOffId"
              defaultValue={callOffsHere.length === 1 ? (callOffsHere[0]?.id ?? '') : ''}
              error={error('callOffId')}
              options={callOffsHere.map((o) => ({
                value: o.id,
                label: `${o.number}${o.automatic ? ' · automatic' : ''} · ${o.callOffDate}`,
              }))}
            />
            <Field
              label="Delivery date"
              name="deliveryDate"
              type="date"
              error={error('deliveryDate')}
            />
          </Row>
          <p className="muted">
            The new delivery is declared with the invoice&apos;s wet weight, moisture and assays
            (source: provisional invoice) and takes the shipment references it prints (B/L, vessel,
            shipment number, place of loading). No lot is created.
          </p>
        </>
      )}
      {choice === 'none' && (
        <p className="notice" role="status">
          The invoice is saved without a delivery.
        </p>
      )}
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
        <Field
          label="Due date (empty: invoice date + the contract's payment days)"
          name="dueDate"
          type="date"
          defaultValue={first.dueDate}
          error={error('dueDate')}
        />
        <Select
          label="Currency"
          name="currency"
          defaultValue={first.currency}
          error={error('currency')}
          options={currencyOptions.map((c) => ({ value: c.value, label: c.value }))}
        />
      </Row>
      <p className="muted">
        The weights, contained metals, metal lines, charges and totals are stored on the invoice as
        printed (above); correct them there before you confirm.
      </p>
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
    /^(contractId|deliveryChoice|deliveryId|callOffId|deliveryDate|externalNumber|invoiceDate|dueDate|currency|postingDate)$/,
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
  } else if (kind === 'provisional_invoice') {
    body = (
      <ProvisionalInvoiceFields
        fields={fields}
        links={links}
        callOffs={options.callOffs ?? []}
        error={error}
      />
    );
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
