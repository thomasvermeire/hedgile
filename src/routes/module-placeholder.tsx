import { useLocation, useOutletContext } from 'react-router';
import { findByPath } from '../navigation/menu';
import type { SessionInfo } from '../navigation/session';

export const handle = { title: 'Hedgile' };

/** Menu entries whose module is not built yet get this page; anything else is "not found". */
export default function ModulePlaceholder() {
  const { pathname } = useLocation();
  const session = useOutletContext<SessionInfo>();
  const found = findByPath(session.menu, pathname.replace(/\/$/, '') || '/');
  if (!found) {
    return (
      <>
        <h1>Page not found</h1>
        <div className="empty-state">
          <p>There is nothing at this address.</p>
        </div>
      </>
    );
  }
  return (
    <>
      <title>{`${found.item.label} · Hedgile`}</title>
      <p className="breadcrumb">{found.trail.join(' / ')}</p>
      <h1>{found.item.label}</h1>
      <div className="empty-state">
        <p>This module is not built yet. It arrives with its own story in the backlog.</p>
      </div>
    </>
  );
}
