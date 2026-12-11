import { useState, type ReactNode } from 'react';
import { chargeBasisText } from './charges';
import { describeHedgingChange } from './changes';
import { Form, Link } from 'react-router';
import { hedgingTotals } from '../hedging/lines';
import { HedgingLinesTable, PricingLinesTable } from '../hedging/LineTables';
import { hedgingUrl } from '../hedging/views';
import { certificateKindLabels } from '../quality/analysis';
import { invoiceKindLabels } from '../invoices/invoices';
import { ReceiptChecks } from '../checks/ReceiptChecks';
import { SpecCheck } from '../checks/SpecCheck';
import { ThreeWayMatch } from '../checks/ThreeWayMatch';
import { useContractChecks, WithChecks, type ChecksState } from '../checks/useContractChecks';
import { PostingDates } from '../ui/PostingDates';
import { DocumentViewer } from '../ui/DocumentViewer';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { WaterfallTab } from '../snapshots/WaterfallTab';
import { StatusChip } from '../ui/DataTable';
import { formatNumber } from '../ui/format';
import { RecordPage } from '../ui/RecordPage';
import { directionLabels } from './contracts';
import { useContractForm, type ContractPickers } from './ContractForm';
import { ContractTabBar } from './ContractTabBar';
import { formTabs, tabsWithErrors } from './form-view';
import { overviewTabs, type ContractOverview, type OverviewTabId } from './overview';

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
  if (lots === 0) return <p className="muted">No lots yet.</p>;
  return (
    <p>
      NWW{' '}
      <Fig type={type} id={id} field="nwwKg">
        {nwwKg} kg
      </Fig>
      , NDW{' '}
      <Fig type={type} id={id} field="ndwKg">
        {ndwKg} kg
      </Fig>
      {elements.map((e) => (
        <span key={e.element}>
          , {e.element}{' '}
          <Fig type={type} id={id} field={`kg:${e.element}`}>
            {e.kg} kg
          </Fig>
        </span>
      ))}
    </p>
  );
}

function OverviewTab({ o }: { o: ContractOverview }) {
  const c = o.contract;
  return (
    <>
      <dl>
        <dt>Partner</dt>
        <dd>
          {c.partnerNumber} · {c.partnerName}
        </dd>
        <dt>Period</dt>
        <dd>
          {c.startDate} to {c.endDate}
          {c.deliveryDate ? `, delivery ${c.deliveryDate}` : ''}
        </dd>
        <dt>Currency</dt>
        <dd>{c.currency}</dd>
        <dt>Spot exchange rate</dt>
        <dd>
          <Fig type="contract" id={c.id} field="spotExchangeRate">
            {c.spotExchangeRate}
          </Fig>
        </dd>
        <dt>Provisional %</dt>
        <dd>
          <Fig type="contract" id={c.id} field="provisionalPct">
            {c.provisionalPct}%
          </Fig>
        </dd>
        {c.fixedCosts && (
          <>
            <dt>Fixed costs</dt>
            <dd>
              <Fig type="contract" id={c.id} field="fixedCosts">
                {c.fixedCosts}
              </Fig>
            </dd>
          </>
        )}
        {c.freightReimbursement && (
          <>
            <dt>Freight reimbursement</dt>
            <dd>
              <Fig type="contract" id={c.id} field="freightReimbursement">
                {c.freightReimbursement}
              </Fig>
            </dd>
          </>
        )}
        <dt>Dates</dt>
        <dd>
          <PostingDates systemDate={c.systemDate} postingDate={c.postingDate} />
        </dd>
      </dl>
      <h3>Charges</h3>
      <ul>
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
      <h3>Delivery maximum per container type (WMT)</h3>
      <ul>
        {c.containerLimits.map((x) => (
          <li key={x.containerType}>
            {x.containerType}{' '}
            <Fig type="contract" id={c.id} field={`limit:${x.containerType}`}>
              {x.maxWmt}
            </Fig>
          </li>
        ))}
      </ul>
      <h3>Items</h3>
      <table className="process-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Material</th>
            <th>Quantity</th>
            <th>Tolerance ±</th>
            <th>Quality</th>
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
    </>
  );
}

function DeliveriesTab({ o, checks }: { o: ContractOverview; checks: ChecksState }) {
  return (
    <>
      <h3>Goods receipts against the contract</h3>
      <WithChecks state={checks}>{(c) => <ReceiptChecks checks={c.receipts} />}</WithChecks>
      <h3>Contract total</h3>
      <Totals type="contract" id={o.contract.id} {...o.totals} />
      <h3>Call-offs</h3>
      <table className="process-table">
        <tbody>
          {o.callOffs.map((c) => (
            <tr key={c.id}>
              <td>{c.number}</td>
              <td>
                <Fig type="call_off" id={c.id} field="quantity">
                  {c.quantity} {c.unit}
                </Fig>
              </td>
              <td>{c.callOffDate}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {o.deliveries.map((d) => {
        const totals = o.deliveryTotals.find((t) => t.deliveryId === d.id)?.totals;
        return (
          <section key={d.id}>
            <h3>
              Delivery {d.number} ({d.deliveryDate})
            </h3>
            {totals && <Totals type="delivery" id={d.id} {...totals} />}
            <table className="process-table">
              <thead>
                <tr>
                  <th>Lot</th>
                  <th>NWW</th>
                  <th>H2O %</th>
                  <th>NDW</th>
                  <th>Metal content</th>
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
          </section>
        );
      })}
    </>
  );
}

function QualityTab({ o, checks }: { o: ContractOverview; checks: ChecksState }) {
  return (
    <>
      <h3>Analyses against the contract quality</h3>
      <WithChecks state={checks}>{(c) => <SpecCheck check={c.spec} />}</WithChecks>
      <h3>Active quality per lot</h3>
      <ul>
        {o.activeQuality.map(({ lotId, quality }) => (
          <li key={lotId}>
            {o.lots.find((l) => l.id === lotId)?.number}:{' '}
            {quality.stage ? `${quality.stage.code} · ${quality.stage.name}` : 'no quality yet'}
          </li>
        ))}
      </ul>
      <h3>Inspection lots</h3>
      <ul>
        {o.inspectionLots.map((i) => (
          <li key={i.id}>
            {i.number} · {i.deliveryNumber} · {i.inspector} · {i.inspectionDate}
          </li>
        ))}
      </ul>
      <h3>Analyses</h3>
      <table className="process-table">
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
      <h3>Certificates</h3>
      <ul>
        {o.certificates.map((c) => (
          <li key={c.id}>
            {c.number} · {certificateKindLabels[c.kind]} · {c.inspectionLotNumber} · {c.lotNumber} ·{' '}
            {c.issuer}
          </li>
        ))}
      </ul>
    </>
  );
}

function InvoicesTab({ o, checks }: { o: ContractOverview; checks: ChecksState }) {
  if (o.invoices.length === 0) return <p className="muted">No invoices yet.</p>;
  return (
    <>
      {o.invoices.map((inv) => (
        <section key={inv.id}>
          <h3>
            {inv.number} · {invoiceKindLabels[inv.kind]} · {inv.invoiceDate}
            {inv.deliveryNumber ? ` · ${inv.deliveryNumber}` : ''}
          </h3>
          <p>
            NWW{' '}
            <Fig type="invoice" id={inv.id} field="nwwKg">
              {inv.nwwKg} kg
            </Fig>
            , NDW{' '}
            <Fig type="invoice" id={inv.id} field="ndwKg">
              {inv.ndwKg} kg
            </Fig>
          </p>
          <table className="process-table">
            <thead>
              <tr>
                <th>Metal</th>
                <th>Assay %</th>
                <th>Payable %</th>
                <th>Price per mt</th>
                <th>Amount</th>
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
          <p>
            Charges {inv.chargesTotal}. Total{' '}
            <Fig type="invoice" id={inv.id} field="total">
              {inv.total}
            </Fig>{' '}
            {inv.currency}, amount due{' '}
            <Fig type="invoice" id={inv.id} field="amountDue">
              {inv.amountDue}
            </Fig>
          </p>
          <WithChecks state={checks}>
            {(c) => {
              const match = c.matches.find((m) => m.invoiceId === inv.id);
              return match ? <ThreeWayMatch match={match} /> : null;
            }}
          </WithChecks>
        </section>
      ))}
    </>
  );
}

function PricingTab({ o }: { o: ContractOverview }) {
  return (
    <PricingLinesTable
      lines={o.metalPricingLines}
      itemLabel={(id) => String(o.contract.items.find((i) => i.id === id)?.lineNo ?? '')}
    />
  );
}

function HedgingTab({ o }: { o: ContractOverview }) {
  return (
    <>
      <HedgingLinesTable lines={o.hedgingLines} totals={hedgingTotals(o.hedgingLines)} />
      <p>
        <Link to={hedgingUrl({ contractId: o.contract.id })}>Open in Hedging</Link>
      </p>
      <ChangesCard o={o} />
    </>
  );
}

/** The change history of the hedging lines: what each date change did to the QPs and the lines. */
function ChangesCard({ o }: { o: ContractOverview }) {
  return (
    <section aria-label="Changes to hedging lines" data-testid="hedging-changes">
      <h3>Changes</h3>
      {o.changes.length === 0 ? (
        <p className="muted">No QP or hedging line has changed since the lines were created.</p>
      ) : (
        <ul>
          {o.changes.map((c) => (
            <li key={c.id}>
              <strong>
                {c.metal} {c.kind === 'final' ? 'final' : 'provisional'}
              </strong>{' '}
              <span className="muted">
                {c.at.slice(0, 10)}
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
    </section>
  );
}

function DocumentsTab({ o }: { o: ContractOverview }) {
  return (
    <DocumentViewer documents={o.documents}>
      <ul>
        {o.documents.map((d) => (
          <li key={d.id}>
            {d.filename} <span className="muted">({d.objectType})</span>
          </li>
        ))}
      </ul>
    </DocumentViewer>
  );
}

const FORM_ID = 'contract-form';

type Errors = Partial<Record<string, string>>;

function breadcrumbOf(direction: 'purchase' | 'sales', last: string) {
  const labels = directionLabels[direction];
  return [
    { label: 'Process' },
    { label: direction === 'purchase' ? 'Purchasing' : 'Sales' },
    { label: 'Contracts', to: `/process/${labels.menu}/contracts` },
    { label: last },
  ];
}

/** The tab to open when a save failed: the first edit tab that has an error. */
function firstErrorTab(errors: Errors): string | null {
  const withErrors = tabsWithErrors(errors);
  return formTabs.find((t) => withErrors.has(t.id))?.id ?? null;
}

const NO_ERRORS: Errors = {};

/** The open tab; after a failed save it moves to the first tab that has an error. */
function useTabOnErrors(errors: Errors) {
  const [tab, setTab] = useState<string>(() => firstErrorTab(errors) ?? 'details');
  const [seen, setSeen] = useState(errors);
  if (seen !== errors) {
    setSeen(errors);
    const first = firstErrorTab(errors);
    if (first) setTab(first);
  }
  return [tab, setTab] as const;
}

/** `contracts/new`: the contract form on a full-width page; the overview tabs wait until it is saved. */
export function NewContractPage({
  direction,
  pickers,
  errors = NO_ERRORS,
}: {
  direction: 'purchase' | 'sales';
  pickers: ContractPickers;
  errors?: Errors | undefined;
}) {
  const form = useContractForm({
    direction,
    contract: null,
    pickers,
    errors,
    contractValue: 'After save',
  });
  const [tab, setTab] = useTabOnErrors(errors);
  return (
    <Form method="post" id={FORM_ID} className="contract-record" noValidate>
      <RecordPage
        breadcrumb={breadcrumbOf(direction, form.title)}
        title={form.title}
        status={<StatusChip>Draft</StatusChip>}
        listUrl={`/process/${directionLabels[direction].menu}/contracts`}
        formId={FORM_ID}
        backToList
        saveLabel="Create contract"
        summary={form.summary}
        tabs={form.tabs}
        activeTab={tab}
        onTabChange={setTab}
        tabBar={
          <ContractTabBar formTabs={form.tabs} current={tab} onSelect={setTab} saved={false} />
        }
        hasErrors={form.hasErrors}
        panel={(id) => form.panel(id)}
      />
    </Form>
  );
}

/**
 * One page per contract: the edit tabs (Details, Item and quality, Pricing conditions, Charges and
 * limits) beside the overview tabs that bring everything together.
 */
export function ContractOverviewPage({
  overview,
  pickers,
  errors = NO_ERRORS,
  contractValue = null,
}: {
  overview: ContractOverview;
  pickers: ContractPickers;
  errors?: Errors | undefined;
  contractValue?: { total: string; currency: string } | null | undefined;
}) {
  const [tab, setTab] = useTabOnErrors(errors);
  const c = overview.contract;
  const form = useContractForm({
    direction: c.direction,
    contract: c,
    pickers,
    errors,
    contractValue: contractValue
      ? `${formatNumber(contractValue.total)} ${contractValue.currency}`
      : 'Not valued yet',
  });
  const checks = useContractChecks(
    c.id,
    tab === 'quality' || tab === 'deliveries' || tab === 'invoices'
  );
  const panels: Record<OverviewTabId, ReactNode> = {
    overview: <OverviewTab o={overview} />,
    deliveries: <DeliveriesTab o={overview} checks={checks} />,
    quality: <QualityTab o={overview} checks={checks} />,
    invoices: <InvoicesTab o={overview} checks={checks} />,
    pricing: <PricingTab o={overview} />,
    hedging: <HedgingTab o={overview} />,
    waterfall: <WaterfallTab contractId={c.id} enabled={tab === 'waterfall'} />,
    documents: <DocumentsTab o={overview} />,
  };
  return (
    <Form method="post" id={FORM_ID} className="contract-record" noValidate>
      <RecordPage
        breadcrumb={breadcrumbOf(c.direction, c.number)}
        title={c.number}
        status={
          <StatusChip tone={c.status === 'open' ? 'success' : 'neutral'}>
            {c.status === 'open' ? 'Open' : 'Closed'}
          </StatusChip>
        }
        listUrl={`/process/${directionLabels[c.direction].menu}/contracts`}
        {...(form.editable ? { formId: FORM_ID } : {})}
        backToList
        saveLabel="Save changes"
        summary={form.summary}
        tabs={[...form.tabs, ...overviewTabs.map((t) => ({ id: t.id, label: t.label }))]}
        activeTab={tab}
        onTabChange={setTab}
        tabBar={<ContractTabBar formTabs={form.tabs} current={tab} onSelect={setTab} saved />}
        hasErrors={form.hasErrors}
        panel={(id) => form.panel(id) ?? panels[id as OverviewTabId]}
      />
    </Form>
  );
}
