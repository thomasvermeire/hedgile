import { describe, expect, it } from 'vitest';
import type { ExtractedField } from './kinds';
import {
  chipText,
  emptyRequired,
  HIGH_CONFIDENCE,
  pageLink,
  pageText,
  sourceCounts,
  sourceStatus,
  summaryText,
} from './review-mode';

const field = (value: string | null, confidence: number): ExtractedField => ({
  value,
  confidence,
  evidence: value,
});

describe('sourceStatus', () => {
  it('AC3: a value read with high confidence is read', () => {
    expect(sourceStatus(field('P118317', 0.97))).toBe('read');
  });

  it('AC3: confidence exactly at the threshold is read, just below it is to check', () => {
    expect(sourceStatus(field('x', HIGH_CONFIDENCE))).toBe('read');
    expect(sourceStatus(field('x', HIGH_CONFIDENCE - 0.001))).toBe('check');
    expect(sourceStatus(field('x', 0.72))).toBe('check');
  });

  it('AC3: a null, empty or blank value, or no field at all, is not in the PDF whatever the confidence', () => {
    expect(sourceStatus(field(null, 0.99))).toBe('missing');
    expect(sourceStatus(field('', 0.99))).toBe('missing');
    expect(sourceStatus(field('   ', 0.99))).toBe('missing');
    expect(sourceStatus(undefined)).toBe('missing');
    expect(sourceStatus(null)).toBe('missing');
  });

  it('AC3: a value the caller knows is ambiguous is to check even at full confidence, but a missing one stays missing', () => {
    expect(sourceStatus(field('Glencore', 1), { ambiguous: true })).toBe('check');
    expect(sourceStatus(field(null, 1), { ambiguous: true })).toBe('missing');
  });

  it('AC3: zero confidence with a value is to check', () => {
    expect(sourceStatus(field('x', 0))).toBe('check');
  });
});

describe('sourceCounts and chipText', () => {
  it('AC5: counts the fields read, to check and not in the PDF', () => {
    const fields = {
      a: field('1', 0.95),
      b: field('2', 0.9),
      c: field('3', 0.5),
      d: field(null, 0),
      e: field('', 0.2),
    };
    expect(sourceCounts(fields)).toEqual({ read: 2, check: 1, missing: 2 });
    expect(sourceCounts(fields, ['a', 'c', 'zzz'])).toEqual({ read: 1, check: 1, missing: 1 });
    expect(sourceCounts({})).toEqual({ read: 0, check: 0, missing: 0 });
  });

  it('AC3: each state has its own text, so colour is never the only signal', () => {
    expect(chipText('read', field('x', 0.97))).toBe('Laimon · 97%');
    expect(chipText('check', field('x', 0.724))).toBe('Check · 72%');
    expect(chipText('missing', field(null, 0))).toBe('Not in PDF');
    expect(chipText('missing', undefined)).toBe('Not in PDF');
  });
});

describe('pageLink and pageText', () => {
  it('AC4: links the stored PDF at the page', () => {
    expect(pageLink('drf_1', 3)).toBe('/api/laimon/drafts/drf_1/file#page=3');
    expect(pageText(3)).toBe('page 3');
  });

  it('AC4: no page, or one that is not a positive whole number, links the whole PDF', () => {
    for (const page of [undefined, null, 0, -1, 2.5, Number.NaN]) {
      expect(pageLink('drf_1', page)).toBe('/api/laimon/drafts/drf_1/file');
      expect(pageText(page)).toBe('Searched all pages');
    }
  });

  it('AC4: the draft id is encoded', () => {
    expect(pageLink('a/b', 1)).toBe('/api/laimon/drafts/a%2Fb/file#page=1');
  });
});

describe('the bottom bar', () => {
  it('AC6: says what is left to check and fill in, or that it is ready', () => {
    expect(summaryText(0, 0)).toBe('Ready to save');
    expect(summaryText(2, 1)).toBe('2 fields to check and 1 to fill in before saving');
    expect(summaryText(1, 0)).toBe('1 field to check before saving');
    expect(summaryText(0, 3)).toBe('3 to fill in before saving');
  });

  it('AC6: lists the required fields that are empty', () => {
    const form = new FormData();
    form.set('partnerId', 'bp_1');
    form.set('startDate', '  ');
    expect(emptyRequired(form)).toEqual([
      'Start date',
      'End date',
      'Currency',
      'Material',
      'Quantity',
      'Unit',
    ]);
  });
});
