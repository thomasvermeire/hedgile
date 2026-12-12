import { describe, expect, it } from 'vitest';
import {
  documentAction,
  documentStateOf,
  readLine,
  recordUrl,
  type DocumentStatus,
} from './document-state';

const base: DocumentStatus = {
  id: 'drf_1',
  filename: 'x.pdf',
  kind: 'purchase_contract',
  state: 'read',
  readingVersion: 1,
  readAt: '2026-12-11T14:05:00.000Z',
  readSource: 'claude',
  objectId: null,
};

describe('documentStateOf', () => {
  it('AC1: an uploaded document nobody read is unread', () => {
    expect(
      documentStateOf({
        kind: 'document',
        status: 'draft',
        readingVersion: null,
        latestChangedFields: false,
      })
    ).toBe('unread');
  });

  it('AC2: a first reading makes it read; AC5: a later reading that changed values makes it changed', () => {
    const facts = { kind: 'purchase_contract', status: 'draft' as const };
    expect(documentStateOf({ ...facts, readingVersion: 1, latestChangedFields: false })).toBe(
      'read'
    );
    expect(documentStateOf({ ...facts, readingVersion: 2, latestChangedFields: true })).toBe(
      'changed'
    );
    expect(documentStateOf({ ...facts, readingVersion: 2, latestChangedFields: false })).toBe(
      'read'
    );
  });

  it('AC4 / AC6: a closed draft is confirmed or discarded whatever its readings', () => {
    const facts = { kind: 'purchase_contract', readingVersion: 3, latestChangedFields: true };
    expect(documentStateOf({ ...facts, status: 'confirmed' })).toBe('confirmed');
    expect(documentStateOf({ ...facts, status: 'discarded' })).toBe('discarded');
  });
});

describe('documentAction', () => {
  it('AC1: unread -> Copy instruction for Claude', () => {
    expect(documentAction({ ...base, kind: 'document', state: 'unread' })).toEqual({
      type: 'copy',
      label: 'Copy instruction for Claude',
    });
  });

  it('AC3: read -> Review contract (Review draft for the other kinds), to the draft page', () => {
    expect(documentAction(base)).toEqual({
      type: 'link',
      label: 'Review contract',
      href: '/laimon/drafts/drf_1',
    });
    for (const kind of ['final_invoice', 'proforma_invoice', 'certificate_of_analysis']) {
      expect(documentAction({ ...base, kind })).toMatchObject({ label: 'Review draft' });
    }
  });

  it('AC5: changed -> Review changes, on the old/new compare', () => {
    expect(documentAction({ ...base, state: 'changed' })).toEqual({
      type: 'link',
      label: 'Review changes',
      href: '/laimon/drafts/drf_1#reading-compare',
    });
  });

  it('AC4: confirmed -> Open contract / invoice / certificate, to the created record', () => {
    expect(documentAction({ ...base, state: 'confirmed', objectId: 'con_1' })).toEqual({
      type: 'link',
      label: 'Open contract',
      href: '/process/purchasing/contracts/con_1',
    });
    expect(
      documentAction({ ...base, kind: 'final_invoice', state: 'confirmed', objectId: 'inv_1' })
    ).toEqual({
      type: 'link',
      label: 'Open invoice',
      href: '/process/purchasing/invoices/inv_1',
    });
    expect(
      documentAction({
        ...base,
        kind: 'certificate_of_analysis',
        state: 'confirmed',
        objectId: 'dlv_1',
      })
    ).toMatchObject({
      label: 'Open certificate',
      href: '/process/quality/certificates-of-analysis',
    });
    // a confirmed draft whose record is not known is a plain label, never a broken link
    expect(documentAction({ ...base, state: 'confirmed', objectId: null })).toEqual({
      type: 'label',
      label: 'Confirmed',
    });
    expect(recordUrl('purchase_contract', 'a/b')).toBe('/process/purchasing/contracts/a%2Fb');
  });

  it('AC6: discarded -> a label, no action', () => {
    expect(documentAction({ ...base, state: 'discarded' })).toEqual({
      type: 'label',
      label: 'Draft discarded',
    });
  });
});

describe('readLine', () => {
  it('AC7: says who read the document and at what time, nothing while unread', () => {
    expect(readLine(base, 'UTC')).toBe('Read by Claude · 14:05');
    expect(readLine({ readAt: base.readAt, readSource: 'laimon' }, 'Europe/Brussels')).toBe(
      'Read by Laimon · 15:05'
    );
    expect(readLine({ readAt: null, readSource: null })).toBeNull();
    expect(readLine({ readAt: 'not a date', readSource: 'claude' })).toBeNull();
  });
});
