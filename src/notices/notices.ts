/**
 * Notices: what a request did NOT finish although its main write succeeded (hedging lines that could not
 * be built, a value snapshot that failed, ...). Those steps never fail the write, so before this the cause
 * was only in the Worker log; now every one is also handed back to the person who acted, whatever the
 * action (a contract save, a lot, a draft confirmed or read again, a price upload, a Claude tool call).
 * Browser-safe and pure: the server collects them on the request's Tenant (`notices.server.ts`) and sends
 * them in the `X-Hedgile-Notices` header; `src/web/api.ts` reads the header and the page shows them.
 */

export interface Notice {
  /** `warning`: done, but a part is missing; `error`: the action itself did not finish. */
  level: 'warning' | 'error';
  /** What is missing, in one line ("Nickel final pricing line not built"). */
  title: string;
  /** The cause in plain words (see `explainCause`). */
  cause: string;
  /** The raw technical message, for whoever looks into it. */
  technical?: string;
}

export const NOTICES_HEADER = 'X-Hedgile-Notices';

/** A header value must be ASCII: JSON, URI-encoded. */
export function encodeNotices(notices: readonly Notice[]): string {
  return encodeURIComponent(JSON.stringify(notices));
}

/** The notices of a header value; [] when there is none or it cannot be read. */
export function decodeNotices(value: string | null | undefined): Notice[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(value));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (n): n is Notice =>
        typeof n === 'object' &&
        n !== null &&
        (n.level === 'warning' || n.level === 'error') &&
        typeof n.title === 'string' &&
        typeof n.cause === 'string'
    );
  } catch {
    return [];
  }
}

/** Known technical failures, worded for the person who acted. The first match wins. */
const KNOWN_CAUSES: ReadonlyArray<{ test: RegExp; cause: string }> = [
  {
    test: /too many subrequests/i,
    cause:
      'Hedgile made more database calls in this one action than Cloudflare allows per request (50 on the free Workers plan), so the rest was not done. Save again; if it keeps happening, the Workers plan limit must be raised or the action made lighter.',
  },
  {
    test: /error connecting to database|fetch failed|connection (refused|terminated|timed out)|ECONNRESET|ETIMEDOUT/i,
    cause: 'The database could not be reached. Try again in a moment.',
  },
  {
    test: /exceeded (the )?(cpu|time) limit|worker exceeded/i,
    cause: 'The action took longer than Cloudflare allows for one request, so it stopped.',
  },
];

/** The cause of an error message in plain words: a known technical failure explained, else the message itself. */
export function explainCause(message: string): string {
  return KNOWN_CAUSES.find((k) => k.test.test(message))?.cause ?? message;
}

/** True when the message is one of the known technical failures (not a business rule). */
export function isTechnicalFailure(message: string): boolean {
  return KNOWN_CAUSES.some((k) => k.test.test(message));
}
