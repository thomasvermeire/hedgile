import type { Tenant } from '../tenancy/tenant.js';
import { createLogger } from '../utils/logger.js';
import { explainCause, type Notice } from './notices.js';

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * A step that must not fail the request did not finish: it is logged (as before) AND handed back to the
 * person on this request (`tenant.notices`, sent in the `X-Hedgile-Notices` header or in the Claude tool
 * result), so the cause is visible at once and not only in the Worker log.
 */
export function reportNotice(
  tenant: Tenant,
  notice: { level?: Notice['level']; title: string; reason: string },
  log: { message: string; fields?: Record<string, unknown> }
): void {
  const level = notice.level ?? 'warning';
  const logger = createLogger('warn');
  const fields = { ...log.fields, reason: notice.reason };
  if (level === 'error') logger.error(log.message, fields);
  else logger.warn(log.message, fields);
  const cause = explainCause(notice.reason);
  tenant.notices?.push({
    level,
    title: notice.title,
    cause,
    ...(cause === notice.reason ? {} : { technical: notice.reason }),
  });
}
