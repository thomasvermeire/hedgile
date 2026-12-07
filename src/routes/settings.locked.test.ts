import { afterEach, describe, expect, it, vi } from 'vitest';
import { loader as valuation } from './settings.valuation';

const valuations = [{ id: 'co_1', name: 'Hedgile Limited', method: 'WAVG' }];

afterEach(() => vi.unstubAllGlobals());

describe('locked settings loaders', () => {
  it('sends the valuation page to sign-in when the API says 401', async () => {
    const assign = vi.fn();
    vi.stubGlobal('window', { location: { assign, pathname: '/settings/valuation', search: '' } });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'unauthenticated' }, { status: 401 }))
    );
    await expect(valuation()).rejects.toBeDefined();
    expect(assign).toHaveBeenCalledWith(
      `/auth/login?returnTo=${encodeURIComponent('/settings/valuation')}`
    );
  });

  it('returns each company with its valuation method from /api/valuation', async () => {
    const fetchMock = vi.fn(async () => Response.json({ valuations }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await valuation();
    expect(fetchMock).toHaveBeenCalledWith('/api/valuation', expect.anything());
    expect(result.valuations).toContainEqual(
      expect.objectContaining({ name: 'Hedgile Limited', method: 'WAVG' })
    );
  });
});
