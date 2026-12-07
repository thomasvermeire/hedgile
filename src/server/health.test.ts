import { describe, expect, it } from 'vitest';
import type { Db } from '../db/client.js';
import { call, createTestEnv } from '../test/context.js';
import { createApp } from './app.js';

const dbThat = (first: Db['first']): Db => ({
  query: async () => [],
  first,
  execute: async () => 0,
  batch: async () => [],
});

describe('GET /health', () => {
  it('is public and reports the database and version', async () => {
    const app = createApp({ db: () => dbThat(async () => ({ ok: 1 }) as never) });
    const res = await call(app, createTestEnv(), 'GET', '/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; database: string; version: string };
    expect(body.ok).toBe(true);
    expect(body.database).toBe('up');
    expect(typeof body.version).toBe('string');
  });

  it('answers 503 when the database is down', async () => {
    const app = createApp({
      db: () =>
        dbThat(async () => {
          throw new Error('connection refused');
        }),
    });
    const res = await call(app, createTestEnv(), 'GET', '/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, database: 'down' });
  });
});
