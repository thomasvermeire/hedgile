import { useLoaderData } from 'react-router';
import type { RecentChangesView } from '../access/changes';
import { api } from '../web/api';

export const handle = { title: 'Recent changes · Settings · Hedgile' };

export async function loader() {
  return api.get<RecentChangesView>('/recent-changes');
}

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export default function RecentChanges() {
  const { changes } = useLoaderData<typeof loader>();
  return (
    <>
      <p className="breadcrumb">Settings</p>
      <h1>Recent changes</h1>
      <p className="muted">
        Every role and access change, and every change to an admin-only setting, with who made it,
        when, and the value before and after. The list only grows: entries cannot be edited or
        removed.
      </p>
      {changes.length === 0 ? (
        <p className="muted">Nothing has changed yet.</p>
      ) : (
        <table className="access-table" aria-label="Recent changes">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>What</th>
              <th>Before</th>
              <th>After</th>
            </tr>
          </thead>
          <tbody>
            {changes.map((c) => (
              <tr key={c.id}>
                <td>{when(c.at)}</td>
                <td>{c.who ?? 'System'}</td>
                <td>{c.subject}</td>
                <td>{c.before ?? '—'}</td>
                <td>{c.after ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
