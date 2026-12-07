import { Link, useLoaderData, useOutletContext } from 'react-router';
import { api } from '../web/api';
import type { HomeCounts, SessionInfo } from '../navigation/session';

export const handle = { title: 'Hedgile' };

export async function loader(): Promise<HomeCounts> {
  return api.get<HomeCounts>('/session/home');
}

export default function Home() {
  const counts = useLoaderData<HomeCounts>();
  const session = useOutletContext<SessionInfo>();
  return (
    <>
      <h1>Welcome, {session.user.name ?? session.user.email}</h1>
      <p className="muted">
        The modules unlock one by one. Start with the master data, or drop a document on Laimon.
      </p>
      <div className="stats">
        <Link to="/master-data/companies" className="stat">
          <span className="stat__value">{counts.companies}</span>
          <span className="stat__label">Companies</span>
        </Link>
        <Link to="/master-data/materials" className="stat">
          <span className="stat__value">{counts.materials}</span>
          <span className="stat__label">Materials</span>
        </Link>
      </div>
    </>
  );
}
