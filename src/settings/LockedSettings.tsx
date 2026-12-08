import { ArrowLeftRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Lock } from '../ui/Lock';
import {
  directionArrows,
  directionLabels,
  type Connection,
  type ConnectionGroup,
  type Direction,
  type LockedSection,
} from './locked-content';

/** The banner at the top of a locked page: a lock and what will come. */
export function LockBanner({ children }: { children: ReactNode }) {
  return (
    <div className="locked-banner" role="note">
      <Lock label="Locked" />
      <p>{children}</p>
    </div>
  );
}

/** The orange "Coming later" badge with a lock, shown next to the title of a locked page. */
export function ComingLaterBadge() {
  return (
    <span className="badge badge--later">
      <Lock label="Locked" />
      Coming later
    </span>
  );
}

/** A locked card: a lock and a sentence on what will come. */
export function LockedCard({ section }: { section: LockedSection }) {
  return (
    <section className="locked-card" aria-label={section.title}>
      <header className="locked-card__header">
        <h2>{section.title}</h2>
        <Lock label={`${section.title} is locked`} />
      </header>
      <p className="muted">{section.explanation}</p>
    </section>
  );
}

/** Columns in reading order: into Hedgile, both ways, from Hedgile. */
const directionOrder: Direction[] = ['inbound', 'both', 'outbound'];

function FlowColumn({ direction, flows }: { direction: Direction; flows: Connection[] }) {
  return (
    <section className="flow-column" aria-label={directionLabels[direction]}>
      <h3 className="flow-column__title">
        <span aria-hidden="true">{directionArrows[direction]}</span> {directionLabels[direction]}
      </h3>
      <ul className="flow-column__list">
        {flows.map((c) => (
          <li key={c.id}>
            <strong>{c.name}</strong>
            <p className="muted">{c.purpose}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The small "Your ERP <-> Hedgile" diagram of the ERP card. */
function ErpDiagram() {
  return (
    <p className="flow-diagram" aria-label="Your ERP and Hedgile exchange data both ways">
      <span className="flow-diagram__node">Your ERP</span>
      <ArrowLeftRight aria-hidden="true" size={18} />
      <span className="flow-diagram__node flow-diagram__node--brand">Hedgile</span>
    </p>
  );
}

/**
 * One group of connections, its flows in columns by direction. Read-only while Connections is
 * locked: no edit, delete or add buttons and no status badges.
 */
export function ConnectionGroupCard({ group }: { group: ConnectionGroup }) {
  const columns = directionOrder
    .map((direction) => ({
      direction,
      flows: group.connections.filter((c) => c.direction === direction),
    }))
    .filter((c) => c.flows.length > 0);
  return (
    <section className="panel-card" aria-label={group.title}>
      <h2>{group.title}</h2>
      <p className="muted">{group.explanation}</p>
      {group.id === 'erp' && <ErpDiagram />}
      <div className="flow-columns">
        {columns.map((c) => (
          <FlowColumn key={c.direction} direction={c.direction} flows={c.flows} />
        ))}
      </div>
    </section>
  );
}
