import { useEffect, useState, type KeyboardEvent } from 'react';
import { api } from '../web/api';
import {
  defaultWaterfallChoice,
  driverDescriptions,
  eventOptions,
  type Bar,
  type Snapshot,
  type Waterfall,
} from './model';

interface WaterfallResponse {
  events: Snapshot[];
  waterfall: Waterfall | null;
}

const WIDTH = 720;
const HEIGHT = 300;
const PAD = { left: 76, right: 16, top: 24, bottom: 44 };

const money = (value: number) =>
  value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface Column {
  key: string;
  label: string;
  /** What the bar shows, as text. */
  amount: string;
  kind: 'total' | 'up' | 'down';
  from: number;
  to: number;
  bar?: Bar;
}

/** The columns of the chart: the start value, the four drivers in order, the end value. */
function columns(waterfall: Waterfall): Column[] {
  const { attribution, start, end } = waterfall;
  const startValue = Number(attribution.from.totalValue);
  let running = startValue;
  const cols: Column[] = [
    {
      key: 'start',
      label: start.label,
      amount: attribution.from.totalValue,
      kind: 'total',
      from: 0,
      to: startValue,
    },
  ];
  for (const bar of attribution.bars) {
    const delta = Number(bar.total);
    cols.push({
      key: bar.driver,
      label: bar.label,
      amount: bar.total,
      kind: delta >= 0 ? 'up' : 'down',
      from: running,
      to: running + delta,
      bar,
    });
    running += delta;
  }
  cols.push({
    key: 'end',
    label: end.label,
    amount: attribution.to.totalValue,
    kind: 'total',
    from: 0,
    to: Number(attribution.to.totalValue),
  });
  return cols;
}

/** The bar's inputs and amounts, shown when a bar is selected. */
function BarDetails({ bar, currency }: { bar: Bar; currency: string }) {
  return (
    <section className="waterfall__details" aria-label={`Inputs behind ${bar.label}`}>
      <h3>{bar.label}</h3>
      <p className="muted">{driverDescriptions[bar.driver]}</p>
      <p>
        Change {bar.total} {currency} (metal {bar.metal}, non-metal {bar.nonMetal})
      </p>
      <table className="process-table">
        <thead>
          <tr>
            <th>Input</th>
            <th>Start</th>
            <th>End</th>
          </tr>
        </thead>
        <tbody>
          {bar.inputs.map((input) => (
            <tr key={input.name}>
              <td>{input.name}</td>
              <td>
                {input.from}
                {input.unit ? ` ${input.unit}` : ''}
              </td>
              <td>
                {input.to}
                {input.unit ? ` ${input.unit}` : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

interface ViewProps {
  events: Snapshot[];
  waterfall: Waterfall | null;
  startId: string;
  endId: string;
  onChange: (startId: string, endId: string) => void;
}

/**
 * The variance waterfall of one contract in inline SVG: the value at the start event, one bar per
 * driver (quantity, quality, market price, pricing conditions, in that order) and the value at the
 * end event. The start can be any event but the final invoice; the end must come after it.
 */
export function WaterfallView({ events, waterfall, startId, endId, onChange }: ViewProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const startIndex = events.findIndex((e) => e.id === startId);
  const options = eventOptions(events);
  const starts = events
    .map((e, i) => ({ e, i }))
    .filter(({ e, i }) => e.event !== 'final_invoice' && i < events.length - 1);
  const ends = events.map((e, i) => ({ e, i })).filter(({ i }) => i > startIndex);

  function changeStart(id: string) {
    const index = events.findIndex((e) => e.id === id);
    const keep = events.findIndex((e) => e.id === endId) > index;
    const fallback = defaultWaterfallChoice(events.slice(index));
    onChange(id, keep ? endId : (fallback?.endId ?? (events[events.length - 1]?.id as string)));
  }

  const cols = waterfall ? columns(waterfall) : [];
  const values = cols.flatMap((c) => [c.from, c.to]);
  const lowest = Math.min(...values);
  const highest = Math.max(...values);
  const span = highest - lowest || Math.abs(highest) || 1;
  // The axis starts below the lowest value so the driver bars are readable next to the totals.
  const yMin = lowest - span * 0.15;
  const yMax = highest + span * 0.08;
  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + (1 - (v - yMin) / (yMax - yMin)) * plotH;
  const slot = cols.length > 0 ? plotW / cols.length : plotW;
  const barW = slot * 0.62;
  const chosen = waterfall?.attribution.bars.find((b) => b.driver === selected) ?? null;

  function onKey(event: KeyboardEvent<SVGGElement>, key: string) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setSelected(key);
    }
  }

  return (
    <div className="waterfall">
      <div className="waterfall__choose">
        <label>
          Start event
          <select value={startId} onChange={(e) => changeStart(e.target.value)}>
            {starts.map(({ e }) => (
              <option key={e.id} value={e.id}>
                {options.find((o) => o.id === e.id)?.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          End event
          <select value={endId} onChange={(e) => onChange(startId, e.target.value)}>
            {ends.map(({ e }) => (
              <option key={e.id} value={e.id}>
                {options.find((o) => o.id === e.id)?.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!waterfall ? (
        <p className="muted">There are not two events to compare yet.</p>
      ) : (
        <>
          <svg
            className="waterfall__svg"
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            role="group"
            aria-label={`Value from ${waterfall.start.label} to ${waterfall.end.label} in ${waterfall.end.currency}`}
          >
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={PAD.top + plotH}
              y2={PAD.top + plotH}
              className="waterfall__axis"
            />
            {[yMin, (yMin + yMax) / 2, yMax].map((v) => (
              <text
                key={v}
                x={PAD.left - 6}
                y={y(v) + 4}
                textAnchor="end"
                className="waterfall__tick"
              >
                {Math.round(v).toLocaleString('en-US')}
              </text>
            ))}
            {cols.map((col, i) => {
              const x = PAD.left + i * slot + (slot - barW) / 2;
              const top = y(Math.max(col.from, col.to));
              const height = Math.max(Math.abs(y(col.from) - y(col.to)), 1);
              const active = col.bar !== undefined;
              const isSelected = col.bar?.driver === selected;
              return (
                <g
                  key={col.key}
                  data-testid={`bar-${col.key}`}
                  className={`waterfall__bar waterfall__bar--${col.kind}${isSelected ? ' waterfall__bar--selected' : ''}`}
                  role={active ? 'button' : undefined}
                  tabIndex={active ? 0 : undefined}
                  aria-pressed={active ? isSelected : undefined}
                  aria-label={`${col.label}: ${col.amount}`}
                  onClick={active ? () => setSelected(col.key) : undefined}
                  onKeyDown={active ? (e) => onKey(e, col.key) : undefined}
                >
                  <rect x={x} y={top} width={barW} height={height} rx={3} />
                  <text
                    x={x + barW / 2}
                    y={top - 5}
                    textAnchor="middle"
                    className="waterfall__value"
                  >
                    {col.kind === 'total'
                      ? money(Number(col.amount))
                      : `${Number(col.amount) >= 0 ? '+' : ''}${money(Number(col.amount))}`}
                  </text>
                  <text
                    x={x + barW / 2}
                    y={HEIGHT - 24}
                    textAnchor="middle"
                    className="waterfall__label"
                  >
                    {col.kind === 'total' ? (i === 0 ? 'Start' : 'End') : col.label}
                  </text>
                </g>
              );
            })}
          </svg>
          <p className="muted waterfall__note">
            {waterfall.end.currency}. The axis does not start at zero. Total change{' '}
            {waterfall.attribution.totalChange}; the four bars add up to it exactly. Select a bar to
            see its inputs.
          </p>
          {chosen ? (
            <BarDetails bar={chosen} currency={waterfall.end.currency} />
          ) : (
            <p className="muted">No bar selected.</p>
          )}
        </>
      )}
    </div>
  );
}

/** The Waterfall tab of the contract overview: loads the events and the waterfall when opened. */
export function WaterfallTab({ contractId, enabled }: { contractId: string; enabled: boolean }) {
  const [choice, setChoice] = useState<{ start?: string; end?: string }>({});
  const [data, setData] = useState<WaterfallResponse | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    const query = new URLSearchParams();
    if (choice.start) query.set('start', choice.start);
    if (choice.end) query.set('end', choice.end);
    const suffix = query.size > 0 ? `?${query.toString()}` : '';
    api
      .get<WaterfallResponse>(
        `/snapshots/contracts/${encodeURIComponent(contractId)}/waterfall${suffix}`
      )
      .then((response) => {
        if (!current) return;
        setData(response);
        setFailed(null);
      })
      .catch(() => current && setFailed('The waterfall could not be loaded.'));
    return () => {
      current = false;
    };
  }, [contractId, enabled, choice.start, choice.end]);

  if (failed) return <p className="field__error">{failed}</p>;
  if (!data) return <p className="muted">{enabled ? 'Loading the waterfall…' : ''}</p>;
  if (data.events.length === 0) {
    return (
      <div className="empty-state">
        <p>No value snapshots yet. One is stored on every event of the contract.</p>
      </div>
    );
  }
  const fallback = defaultWaterfallChoice(data.events);
  const startId = data.waterfall?.start.id ?? fallback?.startId ?? (data.events[0]?.id as string);
  const endId =
    data.waterfall?.end.id ??
    fallback?.endId ??
    (data.events[data.events.length - 1]?.id as string);
  return (
    <WaterfallView
      events={data.events}
      waterfall={data.waterfall}
      startId={startId}
      endId={endId}
      onChange={(start, end) => setChoice({ start, end })}
    />
  );
}
