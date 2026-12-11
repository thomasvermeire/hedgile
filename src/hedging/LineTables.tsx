import { Link } from 'react-router';
import { amount, roundTo, toDecimalString } from '../units/decimal';
import { KnownBadge } from '../ui/KnownBadge';
import { formatNumber } from '../ui/format';
import { PostingDates } from '../ui/PostingDates';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { lineRowClassName } from './backtrading';
import { DEFAULT_QUANTITY_DECIMALS, displayQuantities, displayQuantity } from './display-quantity';
import type { HedgingTotals, MetalPricingLine } from './lines';
import type { PriceStatus } from './quote-price';
import { hedgingUrl, type HedgingLineRow } from './views';

const SIDE_LABELS = { buy: 'Buy', sell: 'Sell' } as const;
const KIND_LABELS = { physical: 'Physical', paper: 'Paper' } as const;
const TYPE_LABELS = { avg: 'AVG', spot: 'Spot' } as const;

const QP_RULE_LABELS: Record<MetalPricingLine['qpRule'], string> = {
  spot: 'Spot',
  first_n_business_days: 'First business days',
  month_average: 'Month average',
  fixed_month: 'Fixed month',
};

/** KNOWN and LAST KNOWN use the shared badge; a line without any published price says so. */
export function PriceStatusBadge({ status }: { status: PriceStatus }) {
  if (status === 'UNPRICED') return <span className="badge badge--unpriced">NO PRICE</span>;
  return <KnownBadge status={status === 'KNOWN' ? 'known' : 'last_known'} />;
}

/** Prices on the Pricing lines screen show this many decimals unless the organisation sets another. */
export const DEFAULT_PRICE_DECIMALS = 5;

/** A USD/kg price for display: rounded half up to `decimals`; the stored price is never changed. */
export function displayPrice(price: string, decimals: number): string {
  return toDecimalString(roundTo(amount(price), decimals), decimals);
}

/** The pricing lines of a contract (or any list of them): what each item prices, and at what price. */
export function PricingLinesTable({
  lines,
  itemLabel,
  priceDecimals = DEFAULT_PRICE_DECIMALS,
  quantityDecimals = DEFAULT_QUANTITY_DECIMALS,
}: {
  lines: readonly MetalPricingLine[];
  /** The contract item's line number or name; the contract page knows it. */
  itemLabel?: (itemId: string) => string;
  /** Decimals of the prices (display only; the organisation's price_display_decimals parameter). */
  priceDecimals?: number;
  /** Decimals of the kg quantities (display only; the organisation's quantity_display_decimals parameter). */
  quantityDecimals?: number;
}) {
  if (lines.length === 0) {
    return <p className="muted">No pricing lines: the contract has no pricing conditions yet.</p>;
  }
  return (
    <table className="process-table" aria-label="Pricing lines">
      <thead>
        <tr>
          <th>Item</th>
          <th>Metal</th>
          <th>Buy/Sell</th>
          <th>Physical/Paper</th>
          <th>Market</th>
          <th>Reference</th>
          <th>Type</th>
          <th>QP month</th>
          <th>Start</th>
          <th>End</th>
          <th>Contained metal</th>
          <th>Currency</th>
          <th>Price (USD/kg)</th>
          <th>Dates</th>
          <th>Hedging lines</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.id} className={lineRowClassName(l)}>
            <td>{itemLabel ? itemLabel(l.itemId) : l.itemId}</td>
            <td>{l.metal}</td>
            <td>{SIDE_LABELS[l.side]}</td>
            <td>{KIND_LABELS[l.lineKind]}</td>
            <td>{l.market}</td>
            <td>{l.referenceName}</td>
            <td title={QP_RULE_LABELS[l.qpRule]}>
              {TYPE_LABELS[l.qpType]} <span className="muted">{l.kind}</span>
              {l.qpEstimated && (
                <span
                  className="badge"
                  title="The event date is not confirmed: the QP uses the best estimate"
                >
                  Estimated
                </span>
              )}
            </td>
            <td>{l.qpMonth ?? ''}</td>
            <td>{l.qpStart ?? ''}</td>
            <td>{l.qpEnd ?? ''}</td>
            <td>
              {l.quantityKg === null ? (
                <span className="muted">not set yet</span>
              ) : (
                <ProvenanceValue objectType="pricing_line" objectId={l.id} field="quantityKg">
                  {displayQuantity(l.quantityKg, quantityDecimals)} kg
                </ProvenanceValue>
              )}
            </td>
            <td>{l.currency}</td>
            <td>
              {l.price === null ? (
                l.kind === 'final' ? (
                  <PriceStatusBadge status={l.priceStatus} />
                ) : (
                  <span className="muted">no price yet</span>
                )
              ) : (
                <>
                  {l.kind === 'final' ? (
                    <ProvenanceValue objectType="pricing_line" objectId={l.id} field="price">
                      {displayPrice(l.price, priceDecimals)}
                    </ProvenanceValue>
                  ) : (
                    displayPrice(l.price, priceDecimals)
                  )}{' '}
                  {/* Fixed / Not Yet Fixed belongs to hedging lines; a provisional line has none. */}
                  {l.kind === 'final' && <PriceStatusBadge status={l.priceStatus} />}
                </>
              )}
            </td>
            <td>
              <PostingDates systemDate={l.systemDate} postingDate={l.postingDate} />
              {l.backtrading && <span className="badge badge--backtrading">Backtrading</span>}
            </td>
            <td>
              {l.kind === 'provisional' ? (
                <span className="muted">none</span>
              ) : (
                <Link to={hedgingUrl({ pricingLineId: l.id })}>
                  {l.hedgingLineCount} {l.hedgingLineCount === 1 ? 'line' : 'lines'}
                </Link>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Hedging lines, originals with their reversals and replacements. Backtrading rows are light red. */
export function HedgingLinesTable({
  lines,
  totals,
  showContext = false,
  quantityDecimals,
}: {
  lines: readonly HedgingLineRow[];
  totals: HedgingTotals;
  /** Contract, metal and reference columns, for lists that span contracts. */
  showContext?: boolean;
  /**
   * Decimals of the kg quantities (display only; the organisation's quantity_display_decimals
   * parameter). When given, each pricing line's shown lines add up to its shown total (the last line
   * takes the remainder) and the total is their sum; without it the stored quantities are shown.
   */
  quantityDecimals?: number;
}) {
  if (lines.length === 0) {
    return <p className="muted">No hedging lines.</p>;
  }
  const shown =
    quantityDecimals === undefined
      ? null
      : displayQuantities(
          lines.map((l) => ({ quantityKg: l.quantityKg, group: l.pricingLineId })),
          quantityDecimals
        );
  return (
    <>
      <table className="process-table" aria-label="Hedging lines">
        <thead>
          <tr>
            {showContext && <th>Contract</th>}
            <th>Metal</th>
            <th>Buy/Sell</th>
            <th>Physical/Paper</th>
            <th>Market</th>
            <th>Reference</th>
            <th>Type</th>
            <th>QP month</th>
            <th>Start</th>
            <th>End</th>
            <th>Quote day</th>
            <th>Lot</th>
            <th>Quantity (kg)</th>
            <th>Currency</th>
            <th>Price (USD/kg)</th>
            <th>Indicator</th>
            <th>Price date</th>
            <th>Dates</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr
              key={l.id}
              className={`${lineRowClassName(l)}${l.isReversal ? ' row--reversal' : ''}`}
            >
              {showContext && (
                <td>
                  <Link to={hedgingUrl({ contractId: l.contractId })}>{l.contractNumber}</Link>
                </td>
              )}
              <td>{l.metal}</td>
              <td>{SIDE_LABELS[l.side]}</td>
              <td>{KIND_LABELS[l.lineKind]}</td>
              <td>{l.market}</td>
              <td>{l.referenceName}</td>
              <td>{TYPE_LABELS[l.qpType]}</td>
              <td>{l.qpMonth ?? ''}</td>
              <td>{l.qpStart ?? ''}</td>
              <td>{l.qpEnd ?? ''}</td>
              <td>{l.quoteDay}</td>
              <td>{l.lotId ?? ''}</td>
              <td>
                <ProvenanceValue objectType="metal_hedging_line" objectId={l.id} field="quantity">
                  {shown ? formatNumber(shown.lines[i]) : l.quantityKg}
                </ProvenanceValue>
              </td>
              <td>{l.currency}</td>
              <td>
                {l.price === null ? (
                  ''
                ) : l.isReversal ? (
                  l.price
                ) : (
                  <ProvenanceValue objectType="metal_hedging_line" objectId={l.id} field="price">
                    {l.price}
                  </ProvenanceValue>
                )}
              </td>
              <td>
                <PriceStatusBadge status={l.status} />
              </td>
              <td>{l.priceDate ?? ''}</td>
              <td>
                <PostingDates systemDate={l.systemDate} postingDate={l.postingDate} />
                {l.backtrading && <span className="badge badge--backtrading">Backtrading</span>}
              </td>
              <td>{l.isReversal ? 'Reversal of the line above' : l.reversed ? 'Reversed' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hedging-totals">
        Total {shown ? formatNumber(shown.total) : totals.quantityKg} kg, value {totals.valueUsd}{' '}
        USD
        {totals.unpricedCount > 0 ? `, ${totals.unpricedCount} lines without a price` : ''}
      </p>
    </>
  );
}
