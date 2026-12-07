import { useLoaderData } from 'react-router';
import { LockBanner, LockedCard } from '../settings/LockedSettings';
import { valuationSections } from '../settings/locked-content';
import type { CompanyValuation } from '../settings/valuation';
import { ValuationOverview } from '../settings/ValuationOverview';
import { api } from '../web/api';

export const handle = { title: 'Valuation & result recognition · Settings · Hedgile' };

export async function loader() {
  return api.get<{ valuations: CompanyValuation[] }>('/valuation');
}

export default function Page() {
  const { valuations } = useLoaderData<typeof loader>();
  return (
    <>
      <p className="breadcrumb">Settings</p>
      <h1>Valuation &amp; result recognition</h1>
      <LockBanner>
        Valuation settings are locked. They arrive with the accounting story; the overview below is
        read-only.
      </LockBanner>
      <ValuationOverview valuations={valuations} />
      {valuationSections.map((s) => (
        <LockedCard key={s.id} section={s} />
      ))}
    </>
  );
}
