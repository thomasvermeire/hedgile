import { HTTPException } from 'hono/http-exception';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Db } from '../db/client.js';
import { ForbiddenError } from '../tenancy/tenant.js';
import { call, createTestEnv } from '../test/context.js';
import { createApp } from './app.js';
import { badRequest, notFound } from './http.js';
import { parseForm, parseJson, parseQuery } from './validate.js';

const unusedDb: Db = {
  query: async () => [],
  first: async () => null,
  execute: async () => 0,
  batch: async () => [],
};

function appWithRoutes() {
  const app = createApp({ db: () => unusedDb });
  const schema = z.object({ name: z.string().min(1), qty: z.coerce.number().int() });
  app.get('/t/forbidden', () => {
    throw new ForbiddenError('Only an admin can do this');
  });
  app.get('/t/boom', () => {
    throw new Error('secret detail');
  });
  app.get('/t/http', () => {
    throw new HTTPException(409, { message: 'conflict' });
  });
  app.get('/t/not-found', () => notFound());
  app.get('/t/bad', () => badRequest('name', 'Already exists'));
  app.post('/t/json', async (c) => c.json(await parseJson(c, schema), 201));
  app.get('/t/query', (c) => c.json(parseQuery(c, schema)));
  app.post('/t/form', async (c) => c.json(await parseForm(c, schema)));
  return app;
}

describe('error mapping', () => {
  const env = createTestEnv();
  const app = appWithRoutes();

  it('maps ZodError to 400 with issues by field', async () => {
    const res = await call(app, env, 'POST', '/t/json', { body: { name: '', qty: 'x' } });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; issues: Record<string, string> };
    expect(body.error).toBe('invalid');
    expect(Object.keys(body.issues).sort()).toEqual(['name', 'qty']);
  });

  it('treats a malformed JSON body as invalid, not as a crash', async () => {
    const res = await app.request(
      'http://localhost/t/json',
      { method: 'POST', body: '{nope', headers: { 'Content-Type': 'application/json' } },
      env
    );
    expect(res.status).toBe(400);
  });

  it('maps ForbiddenError to 403', async () => {
    const res = await call(app, env, 'GET', '/t/forbidden');
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'forbidden', message: 'Only an admin can do this' });
  });

  it('passes an HTTPException through', async () => {
    const res = await call(app, env, 'GET', '/t/http');
    expect(res.status).toBe(409);
  });

  it('notFound() and badRequest() give the API bodies', async () => {
    const nf = await call(app, env, 'GET', '/t/not-found');
    expect(nf.status).toBe(404);
    expect(await nf.json()).toEqual({ error: 'not_found' });
    const bad = await call(app, env, 'GET', '/t/bad');
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'invalid', issues: { name: 'Already exists' } });
  });

  it('hides unexpected errors behind a 500', async () => {
    const res = await call(app, env, 'GET', '/t/boom');
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; message: string };
    // The raw error never leaves the Worker; the person is pointed to the log.
    expect(body).toEqual({
      error: 'internal',
      message: 'Hedgile could not finish this. The cause is in the Worker log (wrangler tail).',
    });
  });

  it('answers unknown paths with a 404 JSON body', async () => {
    const res = await call(app, env, 'GET', '/nothing-here');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });
});

describe('validate helpers', () => {
  const env = createTestEnv();
  const app = appWithRoutes();

  it('parseQuery coerces and validates the query string', async () => {
    const ok = await call(app, env, 'GET', '/t/query?name=a&qty=3');
    expect(await ok.json()).toEqual({ name: 'a', qty: 3 });
    expect((await call(app, env, 'GET', '/t/query?name=a')).status).toBe(400);
  });

  it('parseForm reads multipart fields', async () => {
    const form = new FormData();
    form.set('name', 'x');
    form.set('qty', '2');
    const res = await call(app, env, 'POST', '/t/form', { body: form });
    expect(await res.json()).toEqual({ name: 'x', qty: 2 });
  });
});

describe('configuration', () => {
  it('answers 503 naming each invalid setting, never its value', async () => {
    const app = createApp({ db: () => unusedDb });
    const env = createTestEnv({ SESSION_SECRET: 'short' });
    const res = await call(app, env, 'GET', '/health');
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: 'config', settings: ['SESSION_SECRET'] });
    expect(text).not.toContain('short"');
  });
});
