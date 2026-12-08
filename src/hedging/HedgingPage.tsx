import { Form, useSubmit } from 'react-router';
import { HedgingLinesTable } from './LineTables';
import { PRICE_STATUSES, type HedgingFilter, type HedgingOverview } from './views';

const STATUS_LABELS = { KNOWN: 'KNOWN', LAST_KNOWN: 'LAST KNOWN', UNPRICED: 'NO PRICE' } as const;

/** Process > Hedging: every hedging line, filtered by metal, contract, KNOWN / LAST KNOWN and backtrading. */
export function HedgingPage({
  overview,
  filter,
}: {
  overview: HedgingOverview;
  filter: HedgingFilter;
}) {
  const submit = useSubmit();
  return (
    <>
      <p className="breadcrumb">Process / Hedging</p>
      <h1>Hedging lines</h1>
      <Form
        method="get"
        className="filters"
        aria-label="Filter hedging lines"
        onChange={(e) => submit(e.currentTarget)}
      >
        <label>
          Metal
          <select name="metal" defaultValue={filter.metal ?? ''}>
            <option value="">All metals</option>
            {overview.options.metals.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label>
          QP month
          <select name="qp" defaultValue={filter.qp ?? ''}>
            <option value="">All QPs</option>
            {overview.options.qpMonths.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label>
          Contract
          <select name="contract" defaultValue={filter.contractId ?? ''}>
            <option value="">All contracts</option>
            {overview.options.contracts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.number}
              </option>
            ))}
          </select>
        </label>
        <label>
          Price
          <select name="status" defaultValue={filter.status ?? ''}>
            <option value="">All</option>
            {PRICE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Backtrading
          <select
            name="backtrading"
            defaultValue={filter.backtrading === undefined ? '' : filter.backtrading ? 'yes' : 'no'}
          >
            <option value="">All lines</option>
            <option value="yes">Backtrading only</option>
            <option value="no">Not backtrading</option>
          </select>
        </label>
        {filter.pricingLineId && (
          <input type="hidden" name="pricingLine" value={filter.pricingLineId} />
        )}
        <noscript>
          <button type="submit">Filter</button>
        </noscript>
      </Form>
      {filter.pricingLineId && <p className="muted">Showing the lines of one pricing line.</p>}
      <HedgingLinesTable lines={overview.lines} totals={overview.totals} showContext />
    </>
  );
}
