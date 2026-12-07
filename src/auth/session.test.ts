import { describe, expect, it } from 'vitest';
import {
  constantTimeEqual,
  safeReturnTo,
  signPayload,
  signSession,
  verifyPayload,
  verifySession,
  type SessionData,
} from './session';

const secret = 'a-secret-that-is-at-least-32-characters-long';
const data: SessionData = { userId: 'u_1', organisationId: 'org_1', sessionVersion: 3 };
const t0 = new Date('2026-01-01T00:00:00Z');

describe('session cookie', () => {
  it('round-trips', async () => {
    expect(await verifySession(secret, await signSession(secret, data, t0), t0)).toEqual(data);
  });

  it('rejects another secret, a tampered body and a tampered signature', async () => {
    const value = await signSession(secret, data, t0);
    expect(await verifySession('another-secret-that-is-32-chars-long!', value, t0)).toBeNull();
    const [body, mac] = value.split('.') as [string, string];
    const forged = btoa(JSON.stringify({ ...data, userId: 'u_2', exp: 9999999999 }))
      .replace(/=+$/, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
    expect(await verifySession(secret, `${forged}.${mac}`, t0)).toBeNull();
    expect(await verifySession(secret, `${body}.${mac.slice(0, -2)}AA`, t0)).toBeNull();
  });

  it('rejects empty, malformed and non-base64 values', async () => {
    for (const value of [undefined, '', 'abc', 'a.b.c', '!!!.???', '.']) {
      expect(await verifySession(secret, value, t0)).toBeNull();
    }
  });

  it('expires after 30 days', async () => {
    const value = await signSession(secret, data, t0);
    const day = 24 * 3600 * 1000;
    expect(await verifySession(secret, value, new Date(t0.getTime() + 29 * day))).toEqual(data);
    expect(await verifySession(secret, value, new Date(t0.getTime() + 31 * day))).toBeNull();
  });

  it('rejects a validly signed payload that is not a session', async () => {
    const value = await signPayload(secret, { foo: 'bar' }, 60, t0);
    expect(await verifyPayload(secret, value, t0)).toMatchObject({ foo: 'bar' });
    expect(await verifySession(secret, value, t0)).toBeNull();
  });
});

describe('constantTimeEqual', () => {
  it('compares strings of any length', () => {
    expect(constantTimeEqual('abc', 'abc')).toBe(true);
    expect(constantTimeEqual('abc', 'abd')).toBe(false);
    expect(constantTimeEqual('abc', 'abcd')).toBe(false);
    expect(constantTimeEqual('', '')).toBe(true);
  });
});

describe('safeReturnTo', () => {
  it('keeps same-origin paths with query and hash', () => {
    expect(safeReturnTo('/settings/books?x=1#top')).toBe('/settings/books?x=1#top');
    expect(safeReturnTo('/')).toBe('/');
  });

  it.each([
    undefined,
    null,
    '',
    'settings',
    '//evil.test/x',
    'https://evil.test/',
    '/\\evil.test',
    '/%0d%0a',
    '/a\nb',
    'javascript:alert(1)',
    '/auth/login',
  ])('falls back to / for %s', (value) => {
    expect(safeReturnTo(value as string | null | undefined)).toBe('/');
  });
});
