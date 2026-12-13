import { describe, expect, it } from 'vitest';
import {
  decodeNotices,
  encodeNotices,
  explainCause,
  isTechnicalFailure,
  type Notice,
} from './notices';

const LIMIT =
  'Error connecting to database: Error: Too many subrequests by single Worker invocation. To configure this limit, refer to https://developers.cloudflare.com/workers/wrangler/configuration/#limits';

describe('notices in a header', () => {
  it('survive the round trip, accents and line breaks included (a header must be ASCII)', () => {
    const notices: Notice[] = [
      { level: 'warning', title: 'Nickel final pricing line not built', cause: 'Société\nCo²' },
      { level: 'error', title: 'x', cause: 'y', technical: 'z' },
    ];
    const value = encodeNotices(notices);
    expect(value).toMatch(/^[\x21-\x7e]+$/);
    expect(decodeNotices(value)).toEqual(notices);
  });

  it('read no header, a broken header or foreign shapes as no notices', () => {
    expect(decodeNotices(null)).toEqual([]);
    expect(decodeNotices('%E0%A4%A')).toEqual([]);
    expect(decodeNotices(encodeURIComponent('{"title":"x"}'))).toEqual([]);
    expect(decodeNotices(encodeURIComponent('[{"title":"x","cause":"y","level":"info"}]'))).toEqual(
      []
    );
  });
});

describe('explainCause', () => {
  it('names the Worker subrequest limit (the log line of PC000001) in plain words', () => {
    expect(isTechnicalFailure(LIMIT)).toBe(true);
    expect(explainCause(LIMIT)).toMatch(
      /more database calls in this one action than Cloudflare allows/
    );
  });

  it('names an unreachable database', () => {
    expect(explainCause('Error connecting to database: fetch failed')).toBe(
      'The database could not be reached. Try again in a moment.'
    );
  });

  it('keeps a business reason as it is', () => {
    expect(isTechnicalFailure('The item has no Co in its quality')).toBe(false);
    expect(explainCause('The item has no Co in its quality')).toBe(
      'The item has no Co in its quality'
    );
  });
});
