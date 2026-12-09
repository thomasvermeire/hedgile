import { formatDecimal } from '../units/format';
import {
  monthLabel,
  monthShort,
  monthTiles,
  type MonthTile,
  type MonthlyAverage,
} from './averages';

function Tile({
  title,
  tile,
  unitLabel,
  note,
  change,
}: {
  title: string;
  tile: MonthTile;
  unitLabel: string;
  note: string;
  change?: { direction: 'up' | 'down' | 'same'; text: string } | null;
}) {
  return (
    <section className="card mp-tile" aria-label={title}>
      <div className="mp-label">{title}</div>
      {tile.average === null ? (
        <div className="mp-tile__empty">No prices yet</div>
      ) : (
        <>
          <div className="mp-tile__figure">
            <span className="mp-tile__value">{formatDecimal(tile.average)}</span>
            <span className="mp-tile__unit">{unitLabel}</span>
            {change ? (
              <span className={`mp-tile__change mp-tile__change--${change.direction}`}>
                {change.text}
              </span>
            ) : null}
          </div>
          <div className="mp-tile__note">
            {note} · {tile.count} {tile.count === 1 ? 'price' : 'prices'}
          </div>
        </>
      )}
    </section>
  );
}

/**
 * The two tiles at the top of a metal price page: the average of the current calendar month (the
 * month of `now` in the user's time zone) against the month before. The figures are the Monthly
 * average card's, so they move when a price is added and the page is loaded again.
 */
export function PriceMonthTiles({
  averages,
  unitLabel,
  now = new Date(),
}: {
  averages: MonthlyAverage[];
  unitLabel: string;
  now?: Date;
}) {
  const { current, previous, change } = monthTiles(averages, now);
  const arrow = change?.direction === 'up' ? '▲' : change?.direction === 'down' ? '▼' : '=';
  return (
    <div className="mp-tiles">
      <Tile
        title={`Current month average · ${monthLabel(current.month)}`}
        tile={current}
        unitLabel={unitLabel}
        note="Month to date"
        change={
          change
            ? {
                direction: change.direction,
                text: `${arrow} ${change.pct}% vs ${monthShort(previous.month)}`,
              }
            : null
        }
      />
      <Tile
        title={`Previous month average · ${monthLabel(previous.month)}`}
        tile={previous}
        unitLabel={unitLabel}
        note="Full month"
      />
    </div>
  );
}
