import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BRAND_HEX, renderContractPdf } from './pdf';

const latin1 = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

const doc = {
  contractNumber: 'S118360',
  postingDate: '2018-11-18',
  customer: 'Traxys Far East Limited (customer C000001)',
  clauses: [
    { title: 'Parties', text: 'Hedgile (seller) and Traxys (buyer).' },
    {
      title: 'Quantity',
      text: '657,407.4074 kg, plus or minus 5% (a \\ back-slash, parentheses and euro: (1) €).',
    },
  ],
};

describe('sales contract PDF', () => {
  it('AC1 is a PDF with the Hedgile branding: wordmark, brand blue band, contract number', () => {
    const bytes = renderContractPdf(doc);
    const text = latin1(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('(Hedgile) Tj');
    expect(text).toContain('Sales contract S118360');
    // the brand blue #2f6db5 as PDF rgb
    expect(text).toContain('0.184 0.427 0.71 rg');
    expect(text).toContain('Traxys Far East Limited');
    expect(text).toContain('Page 1 of 1');
  });

  it('uses the brand colour of the app styles', () => {
    const css = readFileSync('src/styles/app.css', 'utf8');
    expect(css).toContain(`--brand: ${BRAND_HEX};`);
  });

  it('writes a cross-reference table whose offsets point at the objects', () => {
    const text = latin1(renderContractPdf(doc));
    const start = Number(/startxref\n(\d+)/.exec(text)?.[1]);
    expect(text.slice(start, start + 4)).toBe('xref');
    const entries = [...text.slice(start).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
    expect(entries.length).toBeGreaterThan(5);
    entries.forEach((offset, i) => {
      expect(text.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
  });

  it('escapes parentheses and back-slashes and maps unsupported characters to ?', () => {
    const text = latin1(
      renderContractPdf({ ...doc, clauses: [{ title: 'Odd', text: 'a (b) \\ c 中' }] })
    );
    expect(text).toContain('a \\(b\\) \\\\ c ?');
  });

  it('flows long wording onto more pages with page numbers', () => {
    const long = 'word '.repeat(2500);
    const text = latin1(renderContractPdf({ ...doc, clauses: [{ title: 'Long', text: long }] }));
    const pages = Number(/\/Count (\d+)/.exec(text)?.[1]);
    expect(pages).toBeGreaterThan(1);
    expect(text).toContain(`Page ${pages} of ${pages}`);
  });
});
