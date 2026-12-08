// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { DocumentInfo } from '../contracts/documents';
import { DocumentViewer } from './DocumentViewer';

afterEach(cleanup);

const doc = (id: string, filename: string): DocumentInfo => ({
  id,
  objectType: 'contract',
  objectId: 'con_1',
  filename,
  contentType: 'application/pdf',
  size: 10,
});

describe('DocumentViewer', () => {
  it('AC2 shows the extracted data next to the attached PDF', () => {
    render(
      <DocumentViewer documents={[doc('att_1', 'contract.pdf')]}>
        <p>Quantity 5000 mt</p>
      </DocumentViewer>
    );
    const frame = screen.getByTitle('contract.pdf');
    expect(frame.getAttribute('src')).toBe('/attachments/att_1');
    const data = screen.getByText('Quantity 5000 mt');
    // both halves sit in the same split container
    expect(data.closest('.doc-split')).toBe(frame.closest('.doc-split'));
    expect(screen.queryByLabelText('Document')).toBeNull();
  });

  it('AC2 lets the user pick between several documents', () => {
    render(
      <DocumentViewer documents={[doc('att_1', 'a.pdf'), doc('att_2', 'b.pdf')]}>
        <p>data</p>
      </DocumentViewer>
    );
    expect(screen.getByTitle('a.pdf').getAttribute('src')).toBe('/attachments/att_1');
    fireEvent.change(screen.getByLabelText('Document'), { target: { value: 'att_2' } });
    expect(screen.getByTitle('b.pdf').getAttribute('src')).toBe('/attachments/att_2');
  });

  it('AC2 says so when nothing is attached', () => {
    render(
      <DocumentViewer documents={[]}>
        <p>data</p>
      </DocumentViewer>
    );
    expect(screen.getByText('No document attached.')).toBeTruthy();
    expect(screen.queryByTitle(/pdf/)).toBeNull();
  });
});
