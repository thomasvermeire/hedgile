import type { ReactNode } from 'react';

/** A form (or record) with a context panel on its right; stacked on a narrow screen. */
export function RecordLayout({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  return (
    <div className="record-layout">
      <div className="record-layout__main">{children}</div>
      {aside}
    </div>
  );
}

/** The right-hand panel: the parent record and running totals, in cards. */
export function ContextPanel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <aside className="context-panel" aria-label={label}>
      {children}
    </aside>
  );
}

export function ContextCard({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="context-card">
      <p className="context-card__eyebrow">{eyebrow}</p>
      {title && <p className="context-card__title">{title}</p>}
      {children}
    </section>
  );
}

/** Label / value pairs. */
export function ContextList({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="context-list">
      {items.map((i) => (
        <div key={i.label} className="context-list__row">
          <dt>{i.label}</dt>
          <dd>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** How much of a whole is used (red when over it); the text next to it says the same in words and figures. */
export function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const share = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div
      className="progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(share)}
    >
      <div
        className={`progress__bar${value > max ? ' progress__bar--over' : ''}`}
        style={{ width: `${share}%` }}
      />
    </div>
  );
}

/** Totals above a list. */
export function StatCards({ items }: { items: { label: string; value: string; unit?: string }[] }) {
  return (
    <dl className="stat-cards">
      {items.map((i) => (
        <div key={i.label} className="stat-card">
          <dt>{i.label}</dt>
          <dd>
            {i.value}
            {i.unit && <span className="muted"> {i.unit}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
