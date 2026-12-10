import { describe, expect, it } from 'vitest';
import type { DraftFields } from './kinds';
import { compareReadings, mergeReading } from './readings';

const f = (value: string | null, edited = false) => ({
  value,
  confidence: 0.9,
  evidence: null,
  ...(edited ? { edited: true } : {}),
});

describe('merging a new reading into a draft', () => {
  const previous: DraftFields = { a: f('1'), b: f('typed', true), c: f('same'), d: f(null) };
  const read: DraftFields = { a: f('2'), b: f('read'), c: f('same'), d: f('now') };

  it('AC4: keeps hand-edited values, takes the others and lists what moved', () => {
    const { fields, applied } = mergeReading(previous, read);
    expect(fields.a?.value).toBe('2');
    expect(fields.b).toMatchObject({ value: 'typed', edited: true });
    expect(fields.c?.value).toBe('same');
    expect(fields.d?.value).toBe('now');
    expect(applied).toEqual(['a', 'd']);
    expect(compareReadings(previous, read, applied)).toEqual([
      { field: 'a', oldValue: '1', newValue: '2', handEdited: false, applied: true },
      { field: 'b', oldValue: 'typed', newValue: 'read', handEdited: true, applied: false },
      { field: 'd', oldValue: null, newValue: 'now', handEdited: false, applied: true },
    ]);
  });
});
