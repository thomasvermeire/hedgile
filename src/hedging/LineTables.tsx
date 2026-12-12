import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { amount, roundTo, toDecimalString } from '../units/decimal';
import { KnownBadge } from '../ui/KnownBadge';
import { formatNumber } from '../ui/format';
import { PostingDates } from '../ui/PostingDates';
import { ProvenanceValue } from '../ui/ProvenanceValue';
import { lineRowClassName } from './backtrading';
import { DEFAULT_QUANTITY_DECIMALS, displayQuantities, displayQuantity } from './display-quantity';
import {
  contractTabHref,
  FIXING_LABELS,
  HEDGING_COLUMNS,
  hedgingSectionAnchor,
  hedgingSections,
  kgPerQuoteDay,
  priceSource,
  PRICING_COLUMNS,
  pricingRowAnchor,
  pricingSections,
  type FixingGroup,
  type HedgingSection,
  type HedgingSubtotal,
  type LineColumn,
  type PriceSource,
  type QpChip,
} from './line-tabs';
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

/** Opens another tab of the contract page (the page's own tab state) and scrolls to `anchor`. */
export type OpenContractTab = (tab: 'pricing' | 'hedging', anchor: string) => void;

/** A link to another tab of the contract page: `?tab=` for a new window, the page's tab state on a click. */
function TabLink({
  tab,
  anchor,
  onOpenTab,
  children,
}: {
  tab: 'pricing' | 'hedging';
  anchor: string;
  onOpenTab: OpenContractTab | undefined;
  children: ReactNode;
}) {
  return (
    <a
      href={contractTabHref(tab, anchor)}
      onClick={(e) => {
        if (!onOpenTab || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        onOpenTab(tab, anchor);
      }}
    >
      {children}
    </a>
  );
}

/**
 * The column widths and headings every metal section of a tab shares: one `<colgroup>` (fixed layout in
 * app.css) so the columns line up from one section to the next.
 */
function ColumnsHead({ columns }: { columns: readonly LineColumn[] }) {
  return (
    <>
      <colgroup>
        {columns.map((c) => (
          <col key={c.label} style={{ width: `${c.width}px` }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c.label} scope="col" className={c.numeric ? 'line-tab__num' : undefined}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
    </>
  );
}

function SourceLabel({ source }: { source: PriceSource }) {
  const modifier = source.toLowerCase().replace(/ /g, '-');
  return <div className={`line-tab__source line-tab__source--${modifier}`}>{source}</div>;
}

function QpChipView({ chip }: { chip: QpChip }) {
  const modifier =
    chip === 'Estimated QP'
      ? 'estimated'
      : chip === 'QP fixed by contract'
        ? 'contract'
        : 'confirmed';
  return <span className={`line-tab__chip line-tab__chip--${modifier}`}>{chip}</span>;
}

/**
 * The pricing lines of a contract, one section per metal: the heading names metal, market, reference,
 * Buy/Sell and Physical/Paper with the QP chip; the table lists the provisional line first and the final
 * line second, each with its price and where it comes from. The individual hedging lines are on the
 * Hedging lines tab; a final line links there with its count.
 */
export function PricingLinesTable({
  lines,
  itemLabel,
  ruleText,
  quoteDays,
  onOpenTab,
  priceDecimals = DEFAULT_PRICE_DECIMALS,
  quantityDecimals = DEFAULT_QUANTITY_DECIMALS,
}: {
  lines: readonly MetalPricingLine[];
  /** The contract item's line number or name, shown when the contract has several items. */
  itemLabel?: (itemId: string) => string;
  /** The QP rule in words (the contract page knows the pricing condition); defaults to the rule's name. */
  ruleText?: (line: MetalPricingLine) => string | undefined;
  /** Distinct quote days per pricing line (from the hedging lines); defaults to the line count. */
  quoteDays?: ReadonlyMap<string, number>;
  /** Opens the Hedging lines tab; without it the link is a plain `?tab=hedging` address. */
  onOpenTab?: OpenContractTab;
  /** Decimals of the prices (display only; the organisation's price_display_decimals parameter). */
  priceDecimals?: number;
  /** Decimals of the kg quantities (display only; the organisation's quantity_display_decimals parameter). */
  quantityDecimals?: number;
}) {
  if (lines.length === 0) {
    return <p className="muted">No pricing lines: the contract has no pricing conditions yet.</p>;
  }
  const sections = pricingSections(lines);
  const items = new Set(sections.map((s) => s.itemId));
  return (
    <>
      {sections.map((s) => (
        <section key={s.key} className="line-tab__section" aria-label={`${s.metal} pricing lines`}>
          <div className="line-tab__head">
            <h4>
              {s.metal}
              {items.size > 1 && itemLabel ? ` · item ${itemLabel(s.itemId)}` : ''}
            </h4>
            <span className="line-tab__meta">
              {s.market} · {s.referenceName} · {SIDE_LABELS[s.side]} · {KIND_LABELS[s.lineKind]}
            </span>
            <QpChipView chip={s.chip} />
          </div>
          <div className="line-tab__scroll">
            <table
              className="line-tab__table line-tab__table--pricing"
              aria-label={`Pricing lines ${s.metal}`}
            >
              <ColumnsHead columns={PRICING_COLUMNS} />
              <tbody>
                {s.lines.map((l) => {
                  const days = quoteDays?.get(l.id) ?? l.hedgingLineCount;
                  const perDay = kgPerQuoteDay(l.quantityKg, days, quantityDecimals);
                  const rule = ruleText?.(l) ?? QP_RULE_LABELS[l.qpRule];
                  return (
                    <tr key={l.id} id={pricingRowAnchor(l.id)} className={lineRowClassName(l)}>
                      <th scope="row">
                        <span className={`line-tab__chip line-tab__chip--${l.kind}`}>
                          {l.kind === 'final' ? 'Final' : 'Provisional'}
                        </span>
                      </th>
                      <td className="line-tab__type">
                        {TYPE_LABELS[l.qpType]} {l.kind}
                        <div className="line-tab__sub">
                          {rule}
                          {l.qpEstimated ? ' · estimated' : ''}
                        </div>
                      </td>
                      <td className="line-tab__date">{l.qpMonth ?? ''}</td>
                      <td className="line-tab__date">{l.qpStart ?? ''}</td>
                      <td className="line-tab__date">{l.qpEnd ?? ''}</td>
                      <td className="line-tab__num">
                        {l.quantityKg === null ? (
                          <span className="muted">not set yet</span>
                        ) : (
                          <ProvenanceValue
                            objectType="pricing_line"
                            objectId={l.id}
                            field="quantityKg"
                          >
                            {displayQuantity(l.quantityKg, quantityDecimals)}
                          </ProvenanceValue>
                        )}
                      </td>
                      <td className="line-tab__num">
                        {l.price === null ? (
                          '—'
                        ) : l.kind === 'final' ? (
                          <ProvenanceValue objectType="pricing_line" objectId={l.id} field="price">
                            {displayPrice(l.price, priceDecimals)}
                          </ProvenanceValue>
                        ) : (
                          // A provisional line's price is read from its own QP, not stored.
                          displayPrice(l.price, priceDecimals)
                        )}
                        <SourceLabel source={priceSource(l)} />
                      </td>
                      <td className="line-tab__dates">
                        <PostingDates systemDate={l.systemDate} postingDate={l.postingDate} />
                        {l.backtrading && (
                          <div>
                            <span className="badge badge--backtrading">Backtrading</span>
                          </div>
                        )}
                      </td>
                      <td className="line-tab__nowrap">
                        {l.kind === 'provisional' ? (
                          <span className="muted">None</span>
                        ) : l.hedgingLineCount === 0 ? (
                          <span className="muted">No lines yet</span>
                        ) : (
                          <>
                            <TabLink
                              tab="hedging"
                              anchor={hedgingSectionAnchor(l.id)}
                              onOpenTab={onOpenTab}
                            >
                              {l.hedgingLineCount} {l.hedgingLineCount === 1 ? 'line' : 'lines'}
                            </TabLink>
                            {perDay && (
                              <div className="line-tab__sub line-tab__nowrap">
                                {formatNumber(perDay)} kg / quote day
                              </div>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  );
}

function SubtotalRows({
  section,
  sub,
  open,
  onToggle,
  priceDecimals,
}: {
  section: HedgingSection;
  sub: HedgingSubtotal;
  open: boolean;
  onToggle: () => void;
  priceDecimals: number;
}) {
  const id = `${hedgingSectionAnchor(section.pricingLineId)}-${sub.group}`;
  const empty = sub.rows.length === 0;
  // Reversed lines and their reversals that net to 0 stay mounted but hidden until asked for.
  const [showHistory, setShowHistory] = useState(false);
  return (
    <>
      <tbody>
        <tr className={`line-tab__subtotal line-tab__subtotal--${sub.group}`}>
          <th scope="row">
            <button
              type="button"
              className="line-tab__toggle"
              aria-expanded={open && !empty}
              aria-controls={id}
              disabled={empty}
              onClick={onToggle}
            >
              <svg
                className="line-tab__chevron"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                aria-hidden="true"
              >
                <path d="M9 6l6 6-6 6" />
              </svg>
              <span className={`line-tab__chip line-tab__chip--${sub.group}`}>
                {FIXING_LABELS[sub.group]}
              </span>
            </button>
          </th>
          <td className="line-tab__num">{sub.count}</td>
          <td />
          <td />
          <td />
          <td className="line-tab__num">{formatNumber(sub.kg)}</td>
          <td className="line-tab__num">
            {sub.price === null ? (
              '—'
            ) : (
              <>
                {displayPrice(sub.price, priceDecimals)}
                <div className="line-tab__sub">
                  {sub.group === 'fixed' ? 'average' : 'average, last known'}
                </div>
              </>
            )}
          </td>
        </tr>
      </tbody>
      <tbody id={id} hidden={!open || empty}>
        {sub.historyCount > 0 && (
          <tr className="line-tab__history">
            <td colSpan={HEDGING_COLUMNS.length}>
              <button
                type="button"
                className="line-tab__history-toggle"
                aria-expanded={showHistory}
                onClick={() => setShowHistory((v) => !v)}
              >
                {showHistory ? 'Hide' : 'Show'} {sub.historyCount} reversed / reversal{' '}
                {sub.historyCount === 1 ? 'line' : 'lines'}
              </button>
            </td>
          </tr>
        )}
        {sub.rows.map(({ line: l, n, shownKg, history }) => (
          <tr
            key={l.id}
            hidden={history && !showHistory}
            className={`line-tab__detail ${lineRowClassName(l)}${l.isReversal ? ' row--reversal' : ''}`}
          >
            <th scope="row" className="line-tab__index">
              {n}
              {l.isReversal ? <span className="line-tab__sub"> reversal</span> : null}
              {l.reversed ? <span className="line-tab__sub"> reversed</span> : null}
            </th>
            <td />
            <td className="line-tab__date">{l.quoteDay}</td>
            <td>{SIDE_LABELS[l.side]}</td>
            <td>{KIND_LABELS[l.lineKind]}</td>
            <td className="line-tab__num">
              <ProvenanceValue objectType="metal_hedging_line" objectId={l.id} field="quantity">
                {formatNumber(shownKg)}
              </ProvenanceValue>
            </td>
            <td className="line-tab__num">
              {l.price === null ? (
                '—'
              ) : l.isReversal ? (
                displayPrice(l.price, priceDecimals)
              ) : (
                <ProvenanceValue objectType="metal_hedging_line" objectId={l.id} field="price">
                  {displayPrice(l.price, priceDecimals)}
                </ProvenanceValue>
              )}{' '}
              <PriceStatusBadge status={l.status} />
            </td>
          </tr>
        ))}
      </tbody>
    </>
  );
}

function HedgingSectionView({
  section: s,
  onOpenTab,
  priceDecimals,
  quantityDecimals,
}: {
  section: HedgingSection;
  onOpenTab: OpenContractTab | undefined;
  priceDecimals: number;
  quantityDecimals: number;
}) {
  const [open, setOpen] = useState<Record<FixingGroup, boolean>>({ fixed: false, open: false });
  const toggle = (group: FixingGroup) => () => setOpen((o) => ({ ...o, [group]: !o[group] }));
  const pl = s.pricingLine;
  return (
    <section
      id={hedgingSectionAnchor(s.pricingLineId)}
      className="line-tab__section"
      aria-label={`${s.metal} hedging lines`}
    >
      <div className="line-tab__head">
        <h4>{s.metal}</h4>
        <span className="line-tab__meta">
          {s.market} · {s.referenceName}
          {s.qpMonth ? ` · QP ${s.qpMonth}` : ''}
          {s.qpStart && s.qpEnd ? ` (${s.qpStart} – ${s.qpEnd})` : ''} · {s.quoteDays}{' '}
          {s.quoteDays === 1 ? 'quote day' : 'quote days'}
        </span>
        {s.chip && <QpChipView chip={s.chip} />}
      </div>
      {pl && (
        <p className="line-tab__from">
          From pricing line:{' '}
          <TabLink tab="pricing" anchor={pricingRowAnchor(pl.id)} onOpenTab={onOpenTab}>
            {pl.kind === 'final' ? 'Final' : 'Provisional'} · {TYPE_LABELS[pl.qpType]} {pl.kind}
            {pl.quantityKg === null
              ? ''
              : ` · ${displayQuantity(pl.quantityKg, quantityDecimals)} kg`}
          </TabLink>
        </p>
      )}
      <div className="line-tab__scroll">
        <table
          className="line-tab__table line-tab__table--hedging"
          aria-label={`Hedging lines ${s.metal}`}
        >
          <ColumnsHead columns={HEDGING_COLUMNS} />
          {(['fixed', 'open'] as const).map((group) => (
            <SubtotalRows
              key={group}
              section={s}
              sub={s[group]}
              open={open[group]}
              onToggle={toggle(group)}
              priceDecimals={priceDecimals}
            />
          ))}
          <tfoot>
            <tr className="line-tab__total">
              <th scope="row">Total</th>
              <td className="line-tab__num">{s.total.count}</td>
              <td />
              <td />
              <td />
              <td className="line-tab__num">{formatNumber(s.total.kg)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

/**
 * The hedging lines of one contract, per metal (per final pricing line): collapsed Fixed and Not yet
 * fixed subtotals that open their lines, and a Total equal to the contained metal. Quantities show
 * `quantityDecimals` and add up exactly (`hedgingSections`); prices show `priceDecimals`.
 */
export function ContractHedgingLines({
  lines,
  pricingLines,
  onOpenTab,
  priceDecimals = DEFAULT_PRICE_DECIMALS,
  quantityDecimals = DEFAULT_QUANTITY_DECIMALS,
}: {
  lines: readonly HedgingLineRow[];
  pricingLines: readonly MetalPricingLine[];
  onOpenTab?: OpenContractTab;
  priceDecimals?: number;
  quantityDecimals?: number;
}) {
  if (lines.length === 0) return <p className="muted">No hedging lines.</p>;
  return (
    <>
      {hedgingSections(lines, pricingLines, quantityDecimals).map((s) => (
        <HedgingSectionView
          key={s.pricingLineId}
          section={s}
          onOpenTab={onOpenTab}
          priceDecimals={priceDecimals}
          quantityDecimals={quantityDecimals}
        />
      ))}
    </>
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
