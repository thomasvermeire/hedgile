// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('api client when signed out', () => {
  it('starts one sign-in when several calls are answered 401 at once', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"error":"unauthorized"}', { status: 401 }));
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, pathname: '/settings', search: '', assign });

    const calls = await Promise.allSettled([api.get('/session'), api.get('/settings')]);

    expect(calls.map((c) => c.status)).toEqual(['rejected', 'rejected']);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/auth/login?returnTo=%2Fsettings');
  });
});
