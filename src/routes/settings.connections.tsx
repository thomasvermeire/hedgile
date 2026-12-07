import { ConnectionGroupCard, LockBanner } from '../settings/LockedSettings';
import { connectionGroups, connectionsIntro } from '../settings/locked-content';

export const handle = { title: 'Connections · Settings · Hedgile' };

export default function Page() {
  return (
    <>
      <p className="breadcrumb">Settings</p>
      <h1>Connections</h1>
      <LockBanner>{connectionsIntro}</LockBanner>
      {connectionGroups.map((g) => (
        <ConnectionGroupCard key={g.id} group={g} />
      ))}
    </>
  );
}
