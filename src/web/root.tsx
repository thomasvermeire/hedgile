import { useEffect } from 'react';
import {
  isRouteErrorResponse,
  Outlet,
  ScrollRestoration,
  useMatches,
  useRouteError,
} from 'react-router';
import { NoticeBanner } from './NoticeBanner';

const DEFAULT_TITLE = 'Hedgile';

/** The `handle.title` of the deepest match that has one. */
export function titleFrom(matches: readonly { handle?: unknown }[]): string {
  for (const match of [...matches].reverse()) {
    const title = (match.handle as { title?: unknown } | undefined)?.title;
    if (typeof title === 'string' && title) return title;
  }
  return DEFAULT_TITLE;
}

/** The top route: sets the document title from the deepest route's `handle.title`. */
export function Root() {
  const matches = useMatches();
  const title = titleFrom(matches);
  useEffect(() => {
    document.title = title;
  }, [title]);
  return (
    <>
      <Outlet />
      <NoticeBanner />
      <ScrollRestoration />
    </>
  );
}

export function RootHydrateFallback() {
  return (
    <main className="auth">
      <div className="auth__card">
        <p className="muted" role="status">
          Loading Hedgile…
        </p>
      </div>
    </main>
  );
}

/** What the person sees when nothing below handled the error. */
export function describeError(error: unknown): { title: string; detail: string } {
  let title = 'Something went wrong';
  let detail = 'Try again, or go back to the start page.';
  if (isRouteErrorResponse(error)) {
    const body = error.data as { kind?: string; settings?: string[] } | string | undefined;
    if (typeof body === 'object' && body?.kind === 'config') {
      title = 'Hedgile is not configured yet';
      detail = `These settings are missing or invalid: ${(body.settings ?? []).join(', ')}. See README.md, "Deploy".`;
    } else if (error.status === 503) {
      title = 'Hedgile is not available';
      detail = 'The service is not configured or temporarily unavailable. Try again shortly.';
    } else if (error.status === 404) {
      title = 'Page not found';
      detail = 'This page does not exist.';
    } else if (error.status === 500 && typeof body === 'string' && body !== 'internal') {
      // The API names known causes (a Worker limit, the database unreachable): show them as they are.
      detail = body;
    } else if (error.status === 403) {
      title = 'Not allowed';
      detail = typeof body === 'string' ? body : 'You do not have permission to do this.';
    }
  }
  return { title, detail };
}

export function RootErrorBoundary() {
  const error = useRouteError();
  const { title, detail } = describeError(error);
  return (
    <main className="auth">
      <div className="auth__card">
        <h1>{title}</h1>
        <p>{detail}</p>
        <a className="button" href="/">
          Go to the start page
        </a>
      </div>
    </main>
  );
}
