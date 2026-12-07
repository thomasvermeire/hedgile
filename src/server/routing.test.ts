/**
 * Which paths reach the Worker before the static assets (wrangler.jsonc `assets.run_worker_first`).
 * Pages of the single-page app (including /auth/signed-out) must be served as assets; only the
 * server's own routes may go to the Worker first, or the page would get the API's JSON 404.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function runWorkerFirst(): string[] {
  const text = readFileSync(join(process.cwd(), 'wrangler.jsonc'), 'utf8')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,(\s*[}\]])/g, '$1');
  const config = JSON.parse(text) as { assets: { run_worker_first: string[] } };
  return config.assets.run_worker_first;
}

function reachesWorkerFirst(path: string): boolean {
  return runWorkerFirst().some((pattern) =>
    pattern.endsWith('/*') ? path.startsWith(pattern.slice(0, -1)) : path === pattern
  );
}

describe('paths the Worker answers before the static assets', () => {
  it.each([
    '/api/session',
    '/auth/login',
    '/auth/callback',
    '/auth/logout',
    '/health',
    '/attachments/att_1',
  ])('AC1 %s goes to the Worker', (path) => {
    expect(reachesWorkerFirst(path)).toBe(true);
  });

  it.each(['/', '/auth/signed-out', '/settings/books', '/account'])(
    'AC1 %s is a page of the single-page app',
    (path) => {
      expect(reachesWorkerFirst(path)).toBe(false);
    }
  );
});
