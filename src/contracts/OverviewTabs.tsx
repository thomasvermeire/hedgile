import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ReceiptChecks } from '../checks/ReceiptChecks';
import { SpecCheck } from '../checks/SpecCheck';
import { ThreeWayMatch } from '../checks/ThreeWayMatch';
import { WithChecks, type ChecksState } from '../checks/useContractChecks';
import type { MetalPricingLine } from '../hedging/lines';
import { DEFAULT_QUANTITY_DECIMALS } from '../hedging/display-quantity';
import { quoteDaysOf } from '../hedging/line-tabs';
import {
  ContractHedgingLines,
  DEFAULT_PRICE_DECIMALS,
  PricingLinesTable,
  type OpenContractTab,
} from '../hedging/LineTables';
import { hedgingUrl } from '../hedging/views';
import { lotsUrl } from '../deliveries/urls';
import { invoiceKindLabels, type Invoice, type PrintedInvoice } from '../invoices/invoices';
import { ReviewCard, StaticLine } from '../laimon/ReviewLine';
import { certificateKindLabels } from '../quality/analysis';
import { WaterfallTab } from '../snapshots/WaterfallTab';
import { DocumentViewer } from '../ui/DocumentViewer';
import { PostingDates } from '../ui/PostingDates';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { AttachPdf } from './AttachPdf';
import { chargeBasisText } from './charges';
import { qpRuleText } from './contracts';
import type { ContractOverview } from './overview';
import { formatDate } from '../ui/format';
import { describeHedgingChange } from './changes';
import { PenaltyResults } from './PenaltyResults';

/**
 * The tabs only a saved contract has (Deliveries and lots, Quality, Invoices, Pricing lines,
 * Hedging lines, Waterfall, Documents), in the visual language of the contract's own tabs: a card per
 * block with the same header, read-only lines and tables. Cards here use the full page width.
 */

/** A figure that opens "Why this value" (see overviewFigures for the full list). */
function Fig({
  type,
  id,
  field,
  children,
}: {
  type: string;
  id: string;
  field: string;
  children: ReactNode;
}) {
  return (
    <ProvenanceValue objectType={type} objectId={id} field={field}>
      {children}
    </ProvenanceValue>
  );
}

function Totals({
  type,
  id,
  nwwKg,
  ndwKg,
  elements,
  lots,
}: {
  type: string;
  id: string;
  nwwKg: string;
  ndwKg: string;
  elements: { element: string; kg: string }[];
  lots: number;
}) {
  if (lots === 0) return <p className="muted rv-empty">No lots yet.</p>;
  return (
    <>
      <StaticLine label="NWW">
        <Fig type={type} id={id} field="nwwKg">
          {nwwKg} kg
        </Fig>
      </StaticLine>
      <StaticLine label="NDW">
        <Fig type={type} id={id} field="ndwKg">
          {ndwKg} kg
        </Fig>
      </StaticLine>
      {elements.map((e) => (
        <StaticLine key={e.element} label={e.element}>
          <Fig type={type} id={id} field={`kg:${e.element}`}>
            {e.kg} kg
          </Fig>
        </StaticLine>
      ))}
    </>
  );
}

/**
 * The last card of a saved contract's Header tab: the system and posting dates and the figures whose
 * "Why this value" only this card opens (provisional %, spot exchange rate, fixed costs, freight
 * reimbursement, charges, container limits, quantity and tolerance per item). It replaces the old
 * Overview tab; the Items table also covers a contract with several items, whose shared tabs only
 * show a note.
 */
export function ContractRecordCard({ o }: { o: ContractOverview }) {
  const c = o.contract;
  return (
    <ReviewCard
      title="Dates and provenance"
      subtitle="When the contract was recorded and why each stored figure is what it is."
      wide
    >
      <StaticLine label="Dates">
        <PostingDates systemDate={c.systemDate} postingDate={c.postingDate} />
      </StaticLine>
      <StaticLine label="Provisional %">
        <Fig type="contract" id={c.id} field="provisionalPct">
          {c.provisionalPct}%
        </Fig>
      </StaticLine>
      <StaticLine label="Spot exchange rate">
        <Fig type="contract" id={c.id} field="spotExchangeRate">
          {c.spotExchangeRate}
        </Fig>
      </StaticLine>
      {c.fixedCosts && (
        <StaticLine label="Fixed costs">
          <Fig type="contract" id={c.id} field="fixedCosts">
            {c.fixedCosts}
          </Fig>
        </StaticLine>
      )}
      {c.freightReimbursement && (
        <StaticLine label="Freight reimbursement">
          <Fig type="contract" id={c.id} field="freightReimbursement">
            {c.freightReimbursement}
          </Fig>
        </StaticLine>
      )}
      <StaticLine label="Charges">
        {c.charges.length === 0 ? (
          <span className="muted">No charges</span>
        ) : (
          <ul className="rv-list">
            {c.charges.map((x) => (
              <li key={x.code}>
                {x.code} {x.direction === 'add' ? '+' : '−'}
                <Fig type="contract" id={c.id} field={`charge:${x.code}`}>
                  {x.amountPerWmt}
                </Fig>{' '}
                {x.currency} {chargeBasisText(x)}
                {x.description ? ` (${x.description})` : ''}
              </li>
            ))}
          </ul>
        )}
      </StaticLine>
      <StaticLine label="Container limits (WMT)">
        {c.containerLimits.length === 0 ? (
          <span className="muted">No container limits</span>
        ) : (
          <ul className="rv-list">
            {c.containerLimits.map((x) => (
              <li key={x.containerType}>
                {x.containerType}{' '}
                <Fig type="contract" id={c.id} field={`limit:${x.containerType}`}>
                  {x.maxWmt}
                </Fig>
              </li>
            ))}
          </ul>
        )}
      </StaticLine>
      <table className="rv-table" aria-label="Items">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Material</th>
            <th scope="col">Quantity</th>
            <th scope="col">Tolerance ±</th>
            <th scope="col">Quality</th>
          </tr>
        </thead>
        <tbody>
          {c.items.map((i) => (
            <tr key={i.id}>
              <td>{i.lineNo}</td>
              <td>
                {i.materialCode} · {i.materialName}
              </td>
              <td>
                <Fig type="contract_item" id={i.id} field="quantity">
                  {i.quantity} {i.unit}
                </Fig>
              </td>
              <td>
                <Fig type="contract_item" id={i.id} field="tolerancePct">
                  {i.tolerancePct}%
                </Fig>
              </td>
              <td>
                {i.qualitySpec ?? ''}{' '}
                {i.quality.map((q) => `${q.element} ${q.percentage}%`).join(', ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReviewCard>
  );
}

export function DeliveriesTab({ o, checks }: { o: ContractOverview; checks: ChecksState }) {
  return (
    <>
      <ReviewCard title="Goods receipts against the contract" wide>
        <WithChecks state={checks}>{(c) => <ReceiptChecks checks={c.receipts} />}</WithChecks>
      </ReviewCard>
      <ReviewCard title="Contract total" wide>
        <Totals type="contract" id={o.contract.id} {...o.totals} />
      </ReviewCard>
      <ReviewCard title="Call-offs" wide>
        {o.callOffs.length === 0 ? (
          <p className="muted rv-empty">No call-offs yet.</p>
        ) : (
          <table className="rv-table">
            <tbody>
              {o.callOffs.map((c) => (
                <tr key={c.id}>
                  <td>{c.number}</td>
                  <td>
                    <Fig type="call_off" id={c.id} field="quantity">
                      {c.quantity} {c.unit}
                    </Fig>
                  </td>
                  <td>{formatDate(c.callOffDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ReviewCard>
      {o.deliveries.map((d) => {
        const totals = o.deliveryTotals.find((t) => t.deliveryId === d.id)?.totals;
        return (
          <ReviewCard
            key={d.id}
            title={`Delivery ${d.number} (${formatDate(d.deliveryDate)})`}
            wide
          >
            {totals && <Totals type="delivery" id={d.id} {...totals} />}
            <table className="rv-table">
              <thead>
                <tr>
                  <th scope="col">Lot</th>
                  <th scope="col">NWW</th>
                  <th scope="col">H2O %</th>
                  <th scope="col">NDW</th>
                  <th scope="col">Metal content</th>
                </tr>
              </thead>
              <tbody>
                {o.lots
                  .filter((l) => l.deliveryId === d.id)
                  .map((l) => (
                    <tr key={l.id}>
                      <td>{l.number}</td>
                      <td>
                        <Fig type="lot" id={l.id} field="nwwKg">
                          {l.nwwKg} kg
                        </Fig>
                      </td>
                      <td>
                        <Fig type="lot" id={l.id} field="h2oPct">
                          {l.h2oPct}%
                        </Fig>
                      </td>
                      <td>
                        <Fig type="lot" id={l.id} field="ndwKg">
                          {l.ndwKg} kg
                        </Fig>
                      </td>
                      <td>
                        {l.elements.map((e) => (
                          <span key={e.element}>
                            {e.element}{' '}
                            <Fig type="lot" id={l.id} field={`pct:${e.element}`}>
                              {e.percentage}%
                            </Fig>{' '}
                            ={' '}
                            <Fig type="lot" id={l.id} field={`kg:${e.element}`}>
                              {e.kg} kg
                            </Fig>{' '}
                          </span>
                        ))}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </ReviewCard>
        );
      })}
    </>
  );
}

export function QualityTab({ o, checks }: { o: ContractOverview; checks: ChecksState }) {
  return (
    <>
      <ReviewCard title="Analyses against the contract quality" wide>
        <WithChecks state={checks}>{(c) => <SpecCheck check={c.spec} />}</WithChecks>
      </ReviewCard>
      {o.penalties ? (
        <ReviewCard title="Impurity penalties: provisional and final" wide>
          <PenaltyResults
            penalties={o.penalties}
            lotUrl={(lotId) => lotsUrl(o.contract.direction, lotId)}
          />
        </ReviewCard>
      ) : null}
      <ReviewCard title="Active quality per lot" wide>
        <ul className="rv-list">
          {o.activeQuality.map(({ lotId, quality }) => (
            <li key={lotId}>
              {o.lots.find((l) => l.id === lotId)?.number}:{' '}
              {quality.stage ? `${quality.stage.code} · ${quality.stage.name}` : 'no quality yet'}
            </li>
          ))}
        </ul>
        {o.activeQuality.length === 0 && <p className="muted rv-empty">No lots yet.</p>}
      </ReviewCard>
      <ReviewCard title="Inspection lots" wide>
        <ul className="rv-list">
          {o.inspectionLots.map((i) => (
            <li key={i.id}>
              {i.number} · {i.deliveryNumber} · {i.inspector} · {formatDate(i.inspectionDate)}
            </li>
          ))}
        </ul>
        {o.inspectionLots.length === 0 && <p className="muted rv-empty">No inspection lots yet.</p>}
      </ReviewCard>
      <ReviewCard title="Analyses" wide>
        {o.analyses.length === 0 ? (
          <p className="muted rv-empty">No analyses yet.</p>
        ) : (
          <table className="rv-table">
            <tbody>
              {o.analyses.map((a) => (
                <tr key={a.id}>
                  <td>{a.lotNumber}</td>
                  <td>{a.stageCode}</td>
                  <td>
                    {a.elements.map((e) => (
                      <span key={e.element}>
                        {e.element}{' '}
                        <Fig type="analysis" id={a.id} field={`pct:${e.element}`}>
                          {e.percentage}% {e.basis}
                        </Fig>{' '}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ReviewCard>
      <ReviewCard title="Certificates" wide>
        <ul className="rv-list">
          {o.certificates.map((c) => (
            <li key={c.id}>
              {c.number} · {certificateKindLabels[c.kind]} · {c.inspectionLotNumber} · {c.lotNumber}{' '}
              · {c.issuer}
            </li>
          ))}
        </ul>
        {o.certificates.length === 0 && <p className="muted rv-empty">No certificates yet.</p>}
      </ReviewCard>
    </>
  );
}

export function InvoicesTab({ o, checks }: { o: ContractOverview; checks: ChecksState }) {
  if (o.invoices.length === 0) {
    return (
      <ReviewCard title="Invoices" wide>
        <p className="muted rv-empty">No invoices yet.</p>
      </ReviewCard>
    );
  }
  return (
    <>
      {o.invoices.map((inv) => (
        <ReviewCard
          key={inv.id}
          title={`${inv.number} · ${invoiceKindLabels[inv.kind]} · ${formatDate(inv.invoiceDate)}${
            inv.deliveryNumber ? ` · ${inv.deliveryNumber}` : ''
          }`}
          wide
        >
          {inv.printed ? (
            <PrintedInvoiceLines inv={inv} printed={inv.printed} />
          ) : (
            <ComputedInvoiceLines inv={inv} />
          )}
          <WithChecks state={checks}>
            {(c) => {
              const match = c.matches.find((m) => m.invoiceId === inv.id);
              return match ? <ThreeWayMatch match={match} /> : null;
            }}
          </WithChecks>
        </ReviewCard>
      ))}
    </>
  );
}

/** An invoice computed by F9 from its weights, assays and prices. */
function ComputedInvoiceLines({ inv }: { inv: Invoice }) {
  return (
    <>
      <StaticLine label="NWW">
        <Fig type="invoice" id={inv.id} field="nwwKg">
          {inv.nwwKg} kg
        </Fig>
      </StaticLine>
      <StaticLine label="NDW">
        <Fig type="invoice" id={inv.id} field="ndwKg">
          {inv.ndwKg} kg
        </Fig>
      </StaticLine>
      <table className="rv-table">
        <thead>
          <tr>
            <th scope="col">Metal</th>
            <th scope="col">Assay %</th>
            <th scope="col">Payable %</th>
            <th scope="col">Price per mt</th>
            <th scope="col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {inv.lines.map((l) => (
            <tr key={l.element}>
              <td>{l.element}</td>
              <td>{l.assayPct}</td>
              <td>{l.payablePct}</td>
              <td>{l.metalPrice}</td>
              <td>
                <Fig type="invoice" id={inv.id} field={`amount:${l.element}`}>
                  {l.amount}
                </Fig>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <StaticLine label="Charges">{inv.chargesTotal}</StaticLine>
      <StaticLine label="Total">
        <Fig type="invoice" id={inv.id} field="total">
          {inv.total}
        </Fig>{' '}
        {inv.currency}
      </StaticLine>
      <StaticLine label="Amount due">
        <Fig type="invoice" id={inv.id} field="amountDue">
          {inv.amountDue}
        </Fig>
      </StaticLine>
    </>
  );
}

/**
 * A provisional invoice confirmed from its draft (story 6b1d7e71): the header, weight lines, contained
 * metals, metal price lines, charge lines and totals exactly as the document prints them.
 */
function PrintedInvoiceLines({ inv, printed: p }: { inv: Invoice; printed: PrintedInvoice }) {
  return (
    <>
      <StaticLine label="Invoice number">{inv.externalNumber ?? ''}</StaticLine>
      <StaticLine
        label="Due date"
        hint={
          inv.dueDateSource === 'payment_days'
            ? "invoice date + the contract's payment days"
            : undefined
        }
      >
        {inv.dueDate ? (
          <Fig type="invoice" id={inv.id} field="dueDate">
            {formatDate(inv.dueDate)}
          </Fig>
        ) : (
          ''
        )}
      </StaticLine>
      <StaticLine label="Pricing month">{p.pricingMonth ?? ''}</StaticLine>
      <StaticLine label="Seller">{p.seller ?? ''}</StaticLine>
      <StaticLine label="Bill to">{[p.billTo, p.attention].filter(Boolean).join(' · ')}</StaticLine>
      <StaticLine label="Material">{p.material ?? ''}</StaticLine>
      <StaticLine label="Country of origin">{p.countryOfOrigin ?? ''}</StaticLine>
      <StaticLine label="Incoterm">{p.incoterm ?? ''}</StaticLine>
      <StaticLine label="Contract number" hint={p.contractReferenceLabel ?? undefined}>
        {p.contractReference ?? ''}
      </StaticLine>
      <StaticLine label="Payment reference">{p.paymentReference ?? ''}</StaticLine>
      <table className="rv-table" aria-label="Weight lines">
        <thead>
          <tr>
            <th scope="col">Container type</th>
            <th scope="col">Unit</th>
            <th scope="col">Wet weight</th>
          </tr>
        </thead>
        <tbody>
          {p.weightLines.map((l, n) => (
            <tr key={n}>
              <td>{l.containerType}</td>
              <td>{l.unit}</td>
              <td>{l.wetWeight}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <StaticLine label="Total wet weight" hint={`${inv.nwwKg} kg`}>
        <Fig type="invoice" id={inv.id} field="nwwKg">
          {p.totalWmt ?? ''} WMT
        </Fig>
      </StaticLine>
      <StaticLine label="Moisture">{p.moisturePct === null ? '' : `${p.moisturePct} %`}</StaticLine>
      <StaticLine label="Dry weight" hint={`${inv.ndwKg} kg`}>
        <Fig type="invoice" id={inv.id} field="ndwKg">
          {p.dmt ?? ''} DMT
        </Fig>
      </StaticLine>
      <table className="rv-table" aria-label="Contained metals">
        <thead>
          <tr>
            <th scope="col">Element</th>
            <th scope="col">Grade %</th>
            <th scope="col">Contained</th>
            <th scope="col">Unit</th>
          </tr>
        </thead>
        <tbody>
          {p.containedMetals.map((m) => (
            <tr key={m.element}>
              <td>{m.element}</td>
              <td>{m.gradePct}</td>
              <td>{m.quantity}</td>
              <td>{m.unit}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="rv-table" aria-label="Metal price lines">
        <thead>
          <tr>
            <th scope="col">Metal</th>
            <th scope="col">Price unit</th>
            <th scope="col">Unit price</th>
            <th scope="col">Payable %</th>
            <th scope="col">Payable amount</th>
          </tr>
        </thead>
        <tbody>
          {p.priceLines.map((l) => (
            <tr key={l.metal}>
              <td>{l.metal}</td>
              <td>{l.priceUnit}</td>
              <td>{l.unitPrice}</td>
              <td>{l.payablePct}</td>
              <td>
                <Fig type="invoice" id={inv.id} field={`amount:${l.metal}`}>
                  {l.payableAmount}
                </Fig>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="rv-table" aria-label="Charge lines">
        <thead>
          <tr>
            <th scope="col">Charge</th>
            <th scope="col">Unit basis</th>
            <th scope="col">Rate</th>
            <th scope="col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {p.charges.map((c) => (
            <tr key={c.code}>
              <td>{c.name}</td>
              <td>{c.unitBasis ?? ''}</td>
              <td>{c.rate ?? ''}</td>
              <td>
                {c.amount === null ? (
                  <span className="muted">On the final invoice</span>
                ) : (
                  <Fig type="invoice" id={inv.id} field={`charge:${c.code}`}>
                    {c.amount}
                  </Fig>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <StaticLine label="Total value">
        <Fig type="invoice" id={inv.id} field="total">
          {inv.total}
        </Fig>{' '}
        {inv.currency}
      </StaticLine>
      <StaticLine label="Provisional">{`${inv.invoicedPct} %`}</StaticLine>
      <StaticLine label="Amount due">
        <Fig type="invoice" id={inv.id} field="amountDue">
          {inv.amountDue}
        </Fig>{' '}
        {inv.currency}
      </StaticLine>
    </>
  );
}

/** The QP rule of a pricing line in words, from the contract's stored pricing condition. */
function ruleTextOf(o: ContractOverview) {
  const terms = new Map(o.pricingLines.map((p) => [p.id, p]));
  return (line: MetalPricingLine) => {
    const t = terms.get(line.id);
    return t ? qpRuleText(t) : undefined;
  };
}

export function PricingTab({ o, onOpenTab }: { o: ContractOverview; onOpenTab?: OpenContractTab }) {
  return (
    <ReviewCard
      title="Pricing lines"
      subtitle="One section per metal: quantities at 100 % contained metal (kg), prices in USD/kg."
      wide
    >
      <PricingLinesTable
        lines={o.metalPricingLines}
        priceDecimals={o.priceDecimals}
        quantityDecimals={o.quantityDecimals}
        ruleText={ruleTextOf(o)}
        quoteDays={quoteDaysOf(o.hedgingLines)}
        {...(onOpenTab ? { onOpenTab } : {})}
        itemLabel={(id) => String(o.contract.items.find((i) => i.id === id)?.lineNo ?? '')}
      />
    </ReviewCard>
  );
}

export function HedgingTab({ o, onOpenTab }: { o: ContractOverview; onOpenTab?: OpenContractTab }) {
  return (
    <ReviewCard
      title="Hedging lines"
      subtitle="Final pricing lines only, one line per quote day. Open a subtotal to see its lines."
      wide
    >
      <ContractHedgingLines
        lines={o.hedgingLines}
        pricingLines={o.metalPricingLines}
        priceDecimals={o.priceDecimals ?? DEFAULT_PRICE_DECIMALS}
        quantityDecimals={o.quantityDecimals ?? DEFAULT_QUANTITY_DECIMALS}
        {...(onOpenTab ? { onOpenTab } : {})}
      />
      <p>
        <Link to={hedgingUrl({ contractId: o.contract.id })}>Open in Hedging</Link>
      </p>
    </ReviewCard>
  );
}

/** The change history of the hedging lines: what each date change did to the QPs and the lines. */
export function ChangesCard({ o }: { o: ContractOverview }) {
  return (
    <ReviewCard title="Changes" subtitle="QP and hedging line changes from event dates" wide>
      <div data-testid="hedging-changes">
        {o.changes.length === 0 ? (
          <p className="muted">No QP or hedging line has changed since the lines were created.</p>
        ) : (
          <ul className="rv-list">
            {o.changes.map((c) => (
              <li key={c.id}>
                <strong>
                  {c.metal} {c.kind === 'final' ? 'final' : 'provisional'}
                </strong>{' '}
                <span className="muted">
                  {formatDate(c.at.slice(0, 10))}
                  {c.who ? `, ${c.who}` : ''}
                </span>
                <ul>
                  {describeHedgingChange(c).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ReviewCard>
  );
}

export function WaterfallCard({ contractId, enabled }: { contractId: string; enabled: boolean }) {
  return (
    <ReviewCard title="Waterfall" wide>
      <WaterfallTab contractId={contractId} enabled={enabled} />
    </ReviewCard>
  );
}

export function DocumentsTab({ o }: { o: ContractOverview }) {
  const [attached, setAttached] = useState<string>();
  return (
    <ReviewCard title="Documents" wide>
      <DocumentViewer
        key={o.documents.map((d) => d.id).join()}
        documents={o.documents}
        initialId={attached}
      >
        <ul className="rv-list">
          {o.documents.map((d) => (
            <li key={d.id}>
              {d.filename} <span className="muted">({d.objectType})</span>
            </li>
          ))}
        </ul>
        <AttachPdf contractId={o.contract.id} onAttached={setAttached} />
      </DocumentViewer>
    </ReviewCard>
  );
}
