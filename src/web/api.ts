/**
 * The browser's way to the Hono API under /api. Client loaders and actions use it:
 * - 401: full-page navigation to LaimonID sign-in, coming back to this page (once, however many
 *   calls are answered 401 together).
 * - 400 `{ error: 'invalid', issues }` (or a 409 that carries `issues`): `send` returns `{ ok: false, errors }` for the form to show.
 * - any other failure: throws react-router `data(...)` with the status, for the route ErrorBoundary.
 * - every answer: notices in the `X-Hedgile-Notices` header (what was not finished, and why) go to the
 *   page's notice banner (`src/web/notices.ts`).
 */
import { data } from 'react-router';
import { decodeNotices, NOTICES_HEADER } from '../notices/notices';
import { publishNotices } from './notices';

export type FieldErrors = Record<string, string>;
export type ApiResult<T> = { ok: true; data: T } | { ok: false; errors: FieldErrors };

interface ErrorBody {
  error?: string;
  message?: string;
  issues?: FieldErrors;
}

export function signInUrl(
  location: { pathname: string; search: string } = window.location
): string {
  return `/auth/login?returnTo=${encodeURIComponent(`${location.pathname}${location.search}`)}`;
}

/** Set once a sign-in has started: the page is leaving, so later 401s must not start another. */
let signingIn = false;

async function call<T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const response = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined || isForm ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  if (response.status === 401) {
    if (!signingIn) {
      signingIn = true;
      window.location.assign(signInUrl());
    }
    throw data('Signed out', { status: 401 });
  }
  // What the action could not finish although it answered (src/notices): shown on the page.
  publishNotices(decodeNotices(response.headers.get(NOTICES_HEADER)));
  const text = await response.text();
  const parsed: unknown = text ? JSON.parse(text) : null;
  if (response.ok) return { ok: true, data: parsed as T };
  const err = (parsed ?? {}) as ErrorBody;
  const isFieldError =
    (response.status === 400 && err.error === 'invalid') ||
    (response.status === 409 && err.issues !== undefined);
  if (isFieldError) {
    return { ok: false, errors: err.issues ?? {} };
  }
  throw data(err.message ?? err.error ?? response.statusText, { status: response.status });
}

async function must<T>(result: Promise<ApiResult<T>>): Promise<T> {
  const r = await result;
  if (!r.ok) throw data(Object.values(r.errors).join(' ') || 'Invalid request', { status: 400 });
  return r.data;
}

export const api = {
  /** GET: the data, or throws (400 included). */
  get: <T>(path: string): Promise<T> => must(call<T>('GET', path)),
  post: <T = unknown>(path: string, body?: unknown) => call<T>('POST', path, body),
  put: <T = unknown>(path: string, body?: unknown) => call<T>('PUT', path, body),
  patch: <T = unknown>(path: string, body?: unknown) => call<T>('PATCH', path, body),
  del: <T = unknown>(path: string) => call<T>('DELETE', path),
  /** multipart upload (FormData body). */
  upload: <T = unknown>(path: string, form: FormData) => call<T>('POST', path, form),
};
