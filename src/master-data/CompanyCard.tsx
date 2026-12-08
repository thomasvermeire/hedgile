import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { PageHeader } from '../ui/PageHeader';
import type { Company } from './companies';
import { CompanyDetails } from './CompanyDetails';

/** "HL" for Hedgile Limited: the first letters of the first two words. */
export function initials(name: string): string {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '');
  return letters.join('') || '?';
}

/** country · stock valuation · base currency */
export function companySummary(c: Company): string {
  return [c.country, c.stockValuationMethod, c.baseCurrency].filter(Boolean).join(' · ');
}

/** One full-width company card: initials badge, name, summary line, Edit pill, grouped fields. */
export function CompanyCard({
  company: c,
  attachments,
}: {
  company: Company;
  attachments: { id: string; filename: string }[];
}) {
  return (
    <section className="company-card panel-card" aria-label={c.name}>
      <header className="company-card__head">
        <span className="company-card__initials" aria-hidden="true">
          {initials(c.name)}
        </span>
        <div className="company-card__title">
          <h2>{c.name}</h2>
          <p className="muted">{companySummary(c)}</p>
        </div>
        <Link to={`?edit=${c.id}`} className="button" aria-label={`Edit ${c.name}`}>
          Edit
        </Link>
      </header>
      <CompanyDetails company={c} attachments={attachments} />
    </section>
  );
}

/** The Companies page body: header with the New company pill, then one card per company. */
export function CompaniesView({
  companies,
  attachments,
  form,
  footer,
}: {
  companies: Company[];
  attachments: { id: string; objectId: string; filename: string }[];
  /** The create or edit form, shown above the cards. */
  form?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <>
      <PageHeader
        eyebrow="Master data"
        title="Companies"
        action={
          <Link to="?new" className="button button--primary">
            <Plus aria-hidden="true" size={16} />
            New company
          </Link>
        }
      >
        The legal entities Hedgile keeps books for, with their valuation method and currencies.
      </PageHeader>
      {footer}
      {form}
      {companies.length === 0 ? (
        <p className="muted">
          No companies yet. Use New company to add one, or drop a document on Laimon.
        </p>
      ) : (
        companies.map((c) => (
          <CompanyCard
            key={c.id}
            company={c}
            attachments={attachments.filter((a) => a.objectId === c.id)}
          />
        ))
      )}
    </>
  );
}
