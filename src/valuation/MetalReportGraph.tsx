import { formatDecimal } from '../units/format';
import type { GraphStack, MetalReport } from './report';

const WIDTH = 420;
const HEIGHT = 240;
const PAD = { top: 12, bottom: 28, left: 12, right: 12 };
const BAR_WIDTH = 90;
/** One colour per stack, the same on both bars so a legend entry means one thing. */
const COLOURS: Record<string, string> = {
  currentFixed: '#2c6e91',
  purchaseCommitmentsPhysical: '#e08a2c',
  purchaseCommitmentsPaper: '#b8b8b8',
  salesCommitmentsPhysical: '#e08a2c',
  salesCommitmentsPaper: '#b8b8b8',
  shortPosition: '#b3261e',
  longPosition: '#1a7f37',
};

export interface Segment {
  key: string;
  label: string;
  kg: number;
  /** Position in kg from the axis: stacks above the axis grow up, negative ones go below it. */
  from: number;
  to: number;
}
export interface Bar {
  name: 'Purchases' | 'Sales';
  segments: Segment[];
}

/** The two stacked bars of a metal from the report's graph data (the sheet's graph tab). */
export function graphBars(report: MetalReport): Bar[] {
  const stack = (name: Bar['name'], stacks: GraphStack[]): Bar => {
    let up = 0;
    let down = 0;
    const segments: Segment[] = [];
    for (const s of stacks) {
      const kg = Number(s.kg);
      if (kg === 0) continue;
      if (kg > 0) {
        segments.push({ key: s.key, label: s.label, kg, from: up, to: up + kg });
        up += kg;
      } else {
        segments.push({ key: s.key, label: s.label, kg, from: down, to: down + kg });
        down += kg;
      }
    }
    return { name, segments };
  };
  return [stack('Purchases', report.graph.purchases), stack('Sales', report.graph.sales)];
}

/** The exposure of one metal as two stacked bars: what is bought against what is sold, in kg of metal. */
export function MetalReportGraph({ report }: { report: MetalReport }) {
  const bars = graphBars(report);
  const all = bars.flatMap((b) => b.segments);
  const max = Math.max(1, ...all.map((s) => s.to));
  const min = Math.min(0, ...all.map((s) => s.to));
  const scale = (HEIGHT - PAD.top - PAD.bottom) / (max - min);
  const y = (kg: number) => PAD.top + (max - kg) * scale;
  const legend = new Map(all.map((s) => [s.key, s.label]));
  const slot = (WIDTH - PAD.left - PAD.right) / bars.length;
  return (
    <figure className="metal-graph" aria-label={`${report.metal} exposure graph`}>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`${report.metal} purchases and sales in kg of metal`}
      >
        <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(0)} y2={y(0)} stroke="#888" />
        {bars.map((bar, i) => {
          const x = PAD.left + slot * i + (slot - BAR_WIDTH) / 2;
          return (
            <g key={bar.name} data-bar={bar.name}>
              {bar.segments.map((s) => (
                <rect
                  key={s.key}
                  data-segment={s.key}
                  data-kg={s.kg}
                  x={x}
                  width={BAR_WIDTH}
                  y={Math.min(y(s.from), y(s.to))}
                  height={Math.abs(y(s.from) - y(s.to))}
                  fill={COLOURS[s.key] ?? '#777'}
                >
                  <title>{`${s.label}: ${formatDecimal(String(s.kg))} kg`}</title>
                </rect>
              ))}
              <text x={x + BAR_WIDTH / 2} y={HEIGHT - 8} textAnchor="middle" fontSize="12">
                {bar.name}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption>
        <ul className="metal-graph__legend">
          {[...legend].map(([key, label]) => (
            <li key={key}>
              <span
                className="metal-graph__swatch"
                style={{ background: COLOURS[key] ?? '#777' }}
              />{' '}
              {label}
            </li>
          ))}
        </ul>
        <table className="visually-hidden">
          <caption className="visually-hidden">{report.metal} graph data (kg of metal)</caption>
          <tbody>
            {bars.map((bar) =>
              bar.segments.map((s) => (
                <tr key={`${bar.name}.${s.key}`}>
                  <th scope="row">
                    {bar.name}: {s.label}
                  </th>
                  <td className="num">{formatDecimal(String(s.kg))}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </figcaption>
    </figure>
  );
}
