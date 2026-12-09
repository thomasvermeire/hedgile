import { useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { SegmentedControl } from '../ui/SegmentedControl';
import { formatDate } from '../ui/format';
import { monthLabel } from './averages';
import {
  DEFAULT_PRESET,
  PRESETS,
  dayNumber,
  monthStarts,
  panWindow,
  presetWindow,
  type ChartWindow,
  type Preset,
} from './chart-window';

export interface ChartPoint {
  date: string;
  /** In the reference's unit. Only used to draw. */
  value: string;
}

interface Props {
  /** Every price, in any order. */
  points: ChartPoint[];
  unitLabel: string;
}

const WIDTH = 1000;
const HEIGHT = 270;
const PAD = { left: 60, right: 20, top: 30, bottom: 40 };
/** Month names closer than this (in chart units) to the one before are left out. */
const MIN_LABEL_GAP = 90;
const KEY_STEP_DAYS = 7;

function formatTick(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: value >= 100 ? 0 : 2 });
}

/**
 * Price chart in inline SVG. Opens on the last 3 months (counted from the latest price); the view
 * is set with the presets or dragged with the mouse (arrow keys move it too).
 */
export function PriceChart({ points, unitLabel }: Props) {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  const first = sorted[0]?.date;
  const last = sorted[sorted.length - 1]?.date;

  const [preset, setPreset] = useState<Preset | null>(DEFAULT_PRESET);
  const [custom, setCustom] = useState<ChartWindow | null>(null);
  const drag = useRef<{ x: number; view: ChartWindow } | null>(null);

  if (!first || !last) {
    return (
      <section className="card mp-chart">
        <p className="muted">No prices yet.</p>
      </section>
    );
  }

  const view: ChartWindow = custom ?? presetWindow(preset ?? DEFAULT_PRESET, first, last);
  const startDay = dayNumber(view.from);
  const endDay = dayNumber(view.to);
  const span = Math.max(endDay - startDay, 1);
  const visible = sorted.filter((p) => p.date >= view.from && p.date <= view.to);

  const numbers = visible.map((p) => Number(p.value));
  let min = Math.min(...numbers);
  let max = Math.max(...numbers);
  if (visible.length === 0) {
    min = 0;
    max = 1;
  }
  const pad = (max - min || Math.abs(max) || 1) * 0.08;
  const yMin = min - pad;
  const yMax = max + pad;

  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (date: string) => PAD.left + ((dayNumber(date) - startDay) / span) * plotW;
  const y = (value: number) => PAD.top + (1 - (value - yMin) / (yMax - yMin)) * plotH;

  const path = visible
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.date).toFixed(1)} ${y(Number(p.value)).toFixed(1)}`)
    .join(' ');
  const yTicks = [0, 1, 2, 3].map((i) => yMin + ((yMax - yMin) * i) / 3);
  // month names: each month that starts inside the window; the window's own first month is named at
  // the left edge unless the next month starts too close to it
  const starts = monthStarts(view.from, view.to);
  const xTicks: { date: string; label: string }[] = [];
  if (starts.length === 0 || x(starts[0] as string) - x(view.from) >= MIN_LABEL_GAP) {
    xTicks.push({ date: view.from, label: monthLabel(view.from.slice(0, 7)) });
  }
  for (const d of starts) {
    const previous = xTicks[xTicks.length - 1];
    if (!previous || x(d) - x(previous.date) >= MIN_LABEL_GAP) {
      xTicks.push({ date: d, label: monthLabel(d.slice(0, 7)) });
    }
  }

  function choose(next: Preset) {
    setPreset(next);
    setCustom(null);
  }

  function moveBy(days: number) {
    setCustom(panWindow(view, days, first as string, last as string));
    setPreset(null);
  }

  function onMouseDown(event: MouseEvent<SVGSVGElement>) {
    drag.current = { x: event.clientX, view };
  }

  function onMouseMove(event: MouseEvent<SVGSVGElement>) {
    const start = drag.current;
    if (!start) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const pixels = rect.width > 0 ? rect.width : WIDTH;
    // Dragging the chart to the right shows earlier dates.
    const days = -((event.clientX - start.x) / pixels) * ((WIDTH / plotW) * span);
    setCustom(panWindow(start.view, days, first as string, last as string));
    setPreset(null);
  }

  function endDrag() {
    drag.current = null;
  }

  function onKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      moveBy(-KEY_STEP_DAYS);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      moveBy(KEY_STEP_DAYS);
    }
  }

  return (
    <section className="card mp-chart">
      <div className="mp-chart__bar">
        <SegmentedControl
          label="Chart view"
          segments={PRESETS.map((p) => ({ id: p, label: p === 'all' ? 'All' : p }))}
          active={preset ?? ''}
          onChange={(id) => choose(id as Preset)}
        />
        <span className="mp-chart__range" data-testid="chart-view">
          {formatDate(view.from)} – {formatDate(view.to)}
        </span>
      </div>
      <svg
        className="mp-chart__svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`Price chart in ${unitLabel}, ${formatDate(view.from)} to ${formatDate(view.to)}. Drag or use the arrow keys to move the view.`}
        tabIndex={0}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={endDrag}
        onMouseLeave={endDrag}
        onKeyDown={onKeyDown}
      >
        {yTicks.map((v) => (
          <g key={v}>
            <line
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={y(v)}
              y2={y(v)}
              className="mp-chart__grid"
            />
            <text x={PAD.left - 6} y={y(v) + 4} textAnchor="end" className="mp-chart__tick">
              {formatTick(v)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text
            key={t.date}
            x={x(t.date)}
            y={HEIGHT - 12}
            textAnchor={t.date === view.from ? 'start' : 'middle'}
            className="mp-chart__tick"
          >
            {t.label}
          </text>
        ))}
        {path ? <path d={path} className="mp-chart__line" fill="none" /> : null}
        {visible.length <= 120
          ? visible.map((p) => (
              <circle
                key={p.date}
                cx={x(p.date)}
                cy={y(Number(p.value))}
                r={3.5}
                className="mp-chart__dot"
              >
                <title>{`${formatDate(p.date)}: ${p.value} ${unitLabel}`}</title>
              </circle>
            ))
          : null}
        {visible.length === 0 ? (
          <text x={WIDTH / 2} y={HEIGHT / 2} textAnchor="middle" className="mp-chart__tick">
            No prices in this view
          </text>
        ) : null}
      </svg>
    </section>
  );
}
