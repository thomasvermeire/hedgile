import { ComingLaterBadge, ConnectionGroupCard } from '../settings/LockedSettings';
import { connectionGroups, connectionsIntro } from '../settings/locked-content';
import { PageHeader } from '../ui/PageHeader';

export const handle = { title: 'Connections · Settings · Hedgile' };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Settings" title="Connections" badge={<ComingLaterBadge />}>
        {connectionsIntro}
      </PageHeader>
      {connectionGroups.map((g) => (
        <ConnectionGroupCard key={g.id} group={g} />
      ))}
    </>
  );
}
