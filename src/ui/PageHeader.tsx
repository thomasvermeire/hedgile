import type { ReactNode } from 'react';
import { Link } from 'react-router';

export interface BreadcrumbItem {
  label: string;
  /** Without an address the item is plain text; the last item is always the current place. */
  to?: string;
}

/** "Process › Purchasing › Lots": links except for the last item, which is the current page. */
export function Breadcrumb({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav aria-label="Breadcrumb" className="breadcrumb">
      <ol className="breadcrumb__list">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`}>
              {item.to && !last ? (
                <Link to={item.to}>{item.label}</Link>
              ) : (
                <span aria-current={last ? 'page' : undefined}>{item.label}</span>
              )}
              {!last && <span aria-hidden="true"> › </span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * The header of a page: a breadcrumb trail (or a plain eyebrow), the title (with an optional badge),
 * a one-line summary such as the count and totals, and the page's actions on the right (one primary
 * action on a list, Save / Cancel on a form).
 */
export function PageHeader({
  eyebrow,
  breadcrumb,
  title,
  badge,
  children,
  action,
}: {
  eyebrow?: string;
  breadcrumb?: BreadcrumbItem[];
  title: string;
  badge?: ReactNode;
  /** The one-line explanation or summary. */
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div className="page-header__text">
        {breadcrumb ? <Breadcrumb items={breadcrumb} /> : <p className="eyebrow">{eyebrow}</p>}
        <h1 className="page-header__title">
          {title}
          {badge}
        </h1>
        {children && <p className="muted page-header__lead">{children}</p>}
      </div>
      {action && <div className="page-header__action">{action}</div>}
    </header>
  );
}
