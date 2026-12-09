import { Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { effectiveReportingCurrency } from '../currencies/currencies';
import { Lock } from '../ui/Lock';
import { stockValuationMeanings, type Company } from './companies';

/**
 * The address on at most three lines: street (both lines joined), postal code, city and region,
 * and the country. The one-line address is the fallback when the separate fields are empty.
 */
export function addressLines(c: Company): string[] {
  if (!c.addressLine1) return [c.address, c.country].filter((l): l is string => Boolean(l));
  const street = [c.addressLine1, c.addressLine2].filter(Boolean).join(', ');
  const place = [[c.postalCode, c.city].filter(Boolean).join(' '), c.stateProvince]
    .filter(Boolean)
    .join(', ');
  return [street, place, c.country].filter((l): l is string => Boolean(l));
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  if (value === null || value === undefined || value === '') return null;
  return (
    <div className="detail">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="company-group" aria-label={title}>
      <h4 className="company-group__title">{title}</h4>
      <dl className="company-group__grid">{children}</dl>
    </section>
  );
}

/** The company's fields in three groups (Identity, Address, Accounting), labels above values. */
export function CompanyDetails({
  company: c,
  attachments,
}: {
  company: Company;
  attachments: { id: string; filename: string }[];
}) {
  const address = addressLines(c);
  const reporting = effectiveReportingCurrency(c);
  return (
    <div className="company-groups">
      <Group title="Identity">
        <Detail label="Legal name" value={c.legalName} />
        <Detail label="Commercial name" value={c.commercialName} />
        <Detail label="Contact person" value={c.contactPerson} />
        <Detail
          label="Contact email"
          value={c.contactEmail ? <a href={`mailto:${c.contactEmail}`}>{c.contactEmail}</a> : null}
        />
        <Detail label="Contact phone" value={c.contactPhone} />
        <Detail label="VAT number" value={c.vatNumber} />
        <Detail label="Registration number" value={c.registrationNumber} />
        <Detail
          label="Website"
          value={
            c.website ? (
              <a
                href={/^https?:\/\//.test(c.website) ? c.website : `https://${c.website}`}
                target="_blank"
                rel="noreferrer"
              >
                {c.website}
              </a>
            ) : null
          }
        />
      </Group>
      <section className="company-group" aria-label="Address">
        <h4 className="company-group__title">Address</h4>
        {address.length > 0 && (
          <address className="company-address">
            {address.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </address>
        )}
      </section>
      <Group title="Accounting">
        <Detail
          label="Stock valuation"
          value={
            c.stockValuationMethod ? (
              <>
                {c.stockValuationMethod}
                <span className="muted"> · {stockValuationMeanings[c.stockValuationMethod]}</span>
              </>
            ) : null
          }
        />
        <Detail
          label="Base currency"
          value={
            <span className="inline-actions">
              {c.baseCurrency}
              <Link
                to="/settings/currencies"
                className="badge badge--fixed"
                aria-label="Fixed: base currency is set in Settings > Currencies"
                title="Base currency is set in Settings > Currencies"
              >
                <Lock label="Base currency is set in Settings > Currencies" />
                Fixed
              </Link>
            </span>
          }
        />
        <Detail
          label="Reporting currency"
          value={
            <span className="inline-actions">
              {reporting.code}{' '}
              {reporting.isDefault && <span className="badge badge--default">Default</span>}
              <Link
                to={`/master-data/companies/${c.id}?tab=currencies`}
                className="icon-button icon-button--small"
                aria-label={`Edit reporting currency of ${c.name}`}
                title="Edit reporting currency"
              >
                <Pencil aria-hidden="true" size={14} />
              </Link>
            </span>
          }
        />
      </Group>
      {attachments.length > 0 && (
        <Group title="Documents">
          <Detail
            label="Files"
            value={attachments.map((a) => (
              <a
                key={a.id}
                href={`/attachments/${a.id}`}
                className="attachment"
                target="_blank"
                rel="noreferrer"
              >
                {a.filename}
              </a>
            ))}
          />
        </Group>
      )}
    </div>
  );
}
