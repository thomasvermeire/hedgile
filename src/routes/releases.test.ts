import { describe, expect, it } from 'vitest';
import { releases } from '../versioning/releases';
import Releases, { handle } from './releases';

describe('releases route', () => {
  it('is a static page titled Releases', () => {
    expect(handle.title).toBe('Releases · Hedgile');
    expect(typeof Releases).toBe('function');
  });

  it('has at least one release to show', () => {
    expect(releases.length).toBeGreaterThan(0);
  });
});
