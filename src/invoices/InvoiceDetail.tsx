import { Link } from 'react-router';
import { TermsMatchSection } from '../checks/TermsMatch';
import { ThreeWayMatch } from '../checks/ThreeWayMatch';
import { TwoStepMatchSection } from '../checks/TwoStepMatch';
import { formatDeviation } from '../checks/deviation';
import type { MatchRow } from '../checks/three-way';
import { StatusChip } from '../ui/DataTable';
import { ContextCard, ContextList, ContextPanel, RecordLayout } from '../ui/ContextPanel';
import { formatDate, formatNumber } from '../ui/format';
import { PageHeader } from '../ui/PageHeader';
import { InvoiceRecalculationSection } from './InvoiceRecalculation';
import { MATCH_TONES } from './InvoicesList';
import { invoiceKindLabels } from './invoices';
import { invoicesUrl, type InvoiceReconciliation, type Settlement } from './reconcile';

const cell = (value: string | null) => (value === null ? '–' : formatNumber(value));

/** Rows of the three-way match, in the order given, as a compact table (the full match is below). */
function RowsTable({ title, rows }: { title: string; rows: MatchRow[] }) {
  if (rows.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2>{title}</h2>
      <table className="process-table">
        <thead>
          <tr>
            <th>Field</th>
            <th>Invoice</th>
            <th>Hedgile</th>
            <th>Compared with</th>
            <th>Deviation</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={r.status === 'flagged' ? 'check-flagged' : ''}>
              <td>
                {r.label}
                {r.unit ? <span className="muted"> ({r.unit})</span> : null}
              </td>
              <td>{cell(r.invoice)}</td>
              <td>{cell(r.expected)}</td>
              <td>{r.expectedSource}</td>
              <td>{r.status === 'not_comparable' ? 'n/a' : formatDeviation(r.deviationPct)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function SettlementSection({ s, currency }: { s: Settlement; currency: string }) {
  const money = (v: string) => `${formatNumber(v)} ${currency}`;
  return (
    <section aria-label="Settlement of the provisional invoices">
      <h2>Settlement of the provisional invoices</h2>
      {s.settled.length === 0 ? (
        <p className="muted">
          This final invoice settles no provisional invoice: nothing was paid on it before.
        </p>
      ) : (
        <>
          <p className="muted">
            {s.basis === 'tied'
              ? 'The final invoice names the provisional invoice it settles.'
              : 'The final invoice names none: it settles every provisional invoice of its delivery.'}
          </p>
          <table className="process-table">
            <thead>
              <tr>
                <th>Provisional invoice</th>
                <th>Date</th>
                <th>Total</th>
                <th>Already paid</th>
              </tr>
            </thead>
            <tbody>
              {s.settled.map((i) => (
                <tr key={i.id}>
                  <td>
                    <Link to={invoicesUrl(i.id)}>{i.externalNumber ?? i.number}</Link>
                  </td>
                  <td>{formatDate(i.invoiceDate)}</td>
                  <td>{money(i.total)}</td>
                  <td>{money(i.amountDue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <table className="process-table">
        <thead>
          <tr>
            <th>Balance</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Final value</td>
            <td>{money(s.finalTotal)}</td>
          </tr>
          <tr>
            <td>Already paid</td>
            <td>{money(s.amountPaid)}</td>
          </tr>
          <tr>
            <td>Expected balance (final value less already paid)</td>
            <td>{money(s.expectedBalance)}</td>
          </tr>
          <tr className={s.status === 'flagged' ? 'check-flagged' : ''}>
            <td>Balance on the vendor&apos;s invoice (amount due)</td>
            <td>{money(s.vendorBalance)}</td>
          </tr>
        </tbody>
      </table>
      <p>
        Deviation of the balance: <strong>{formatDeviation(s.deviationPct)}</strong>{' '}
        {s.status === 'flagged' ? (
          <StatusChip tone="danger">Above ±{s.tolerancePct}%</StatusChip>
        ) : (
          <StatusChip tone="success">Within ±{s.tolerancePct}%</StatusChip>
        )}
      </p>
    </section>
  );
}

/**
 * One purchase invoice reconciled with its lots: weights and water, assays against the lots and
 * the active analysis, and, for a final invoice, the balance after the provisional payments. The
 * figures are the three-way match's; the whole match follows below.
 */
export function InvoiceDetail({ rec }: { rec: InvoiceReconciliation }) {
  const pick = (keys: (r: MatchRow) => boolean) => rec.match.rows.filter(keys);
  const quantity = pick((r) => ['nww', 'ndw', 'h2o'].includes(r.key));
  const analysis = pick((r) => r.key.startsWith('assay:'));
  const lotContent = pick((r) => r.key.startsWith('lotAssay:'));
  const name = rec.externalNumber ?? rec.number;

  return (
    <>
      <PageHeader
        breadcrumb={[
          { label: 'Process' },
          { label: 'Purchasing' },
          { label: 'Invoices', to: invoicesUrl() },
          { label: name },
        ]}
        title={name}
        badge={
          <>
            {' '}
            <StatusChip tone={MATCH_TONES[rec.matchStatus]}>{rec.matchText}</StatusChip>
          </>
        }
      >
        {invoiceKindLabels[rec.kind]} of {formatDate(rec.invoiceDate)}, compared with the lots of{' '}
        {rec.deliveryNumber ?? 'the contract'} and the {rec.match.qualityStage} quality; tolerance{' '}
        {rec.match.tolerancePct}% (Settings).
      </PageHeader>
      <RecordLayout
        aside={
          <ContextPanel label="Invoice context">
            <ContextCard eyebrow="Invoice" title={name}>
              <ContextList
                items={[
                  { label: 'Type', value: invoiceKindLabels[rec.kind] },
                  { label: 'Vendor', value: rec.vendor },
                  {
                    label: 'Contract',
                    value: (
                      <Link
                        to={`/process/purchasing/contracts/${encodeURIComponent(rec.contractId)}`}
                      >
                        {rec.contractNumber}
                      </Link>
                    ),
                  },
                  { label: 'Delivery', value: rec.deliveryNumber ?? '—' },
                  { label: 'Date', value: formatDate(rec.invoiceDate) },
                  { label: 'Total', value: `${formatNumber(rec.total)} ${rec.currency}` },
                  { label: 'Amount due', value: `${formatNumber(rec.amountDue)} ${rec.currency}` },
                ]}
              />
            </ContextCard>
          </ContextPanel>
        }
      >
        <RowsTable title="Weights and water" rows={quantity} />
        <RowsTable title="Assays against the lots' metal content" rows={lotContent} />
        <RowsTable
          title={`Assays against the ${rec.match.qualityStage === 'lots' ? 'lots' : `${rec.match.qualityStage} analysis`}`}
          rows={analysis}
        />
        <InvoiceRecalculationSection recalc={rec.recalculation} />
        {rec.settlement && <SettlementSection s={rec.settlement} currency={rec.currency} />}
        {rec.twoStep && <TwoStepMatchSection match={rec.twoStep} />}
        {rec.terms && <TermsMatchSection terms={rec.terms} />}
        <ThreeWayMatch match={rec.match} />
      </RecordLayout>
    </>
  );
}
