import type { AppVersion } from '../versioning/version';
import type { MenuItem } from './menu';

/** The body of GET /api/session: everything the app shell needs. */
export interface SessionInfo {
  user: { id: string; email: string; name: string | null };
  organisation: { id: string; name: string };
  role: 'admin' | 'user';
  testMode: boolean;
  version: AppVersion;
  menu: MenuItem[];
  /** Whether Laimon (the Claude API) is configured; the panel is disabled otherwise. */
  laimonEnabled: boolean;
}

export type { HomeCounts, HomeSummary } from '../home/home';
