import { LockBanner, LockedCard } from '../settings/LockedSettings';
import { ledgerSections } from '../settings/locked-content';

export const handle = { title: 'Ledgers · Settings · Hedgile' };

export default function Page() {
  return (
    <>
      <p className="breadcrumb">Settings</p>
      <h1>Ledgers</h1>
      <LockBanner>Ledgers are locked. They arrive with the accounting story.</LockBanner>
      {ledgerSections.map((s) => (
        <LockedCard key={s.id} section={s} />
      ))}
    </>
  );
}
