import type { ReactNode } from 'react';

/** The header of a redesigned page: eyebrow, title (with an optional badge), explanation, action. */
export function PageHeader({
  eyebrow,
  title,
  badge,
  children,
  action,
}: {
  eyebrow: string;
  title: string;
  badge?: ReactNode;
  /** The one-line explanation. */
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div className="page-header__text">
        <p className="eyebrow">{eyebrow}</p>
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
