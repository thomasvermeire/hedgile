/**
 * The Hedgile-branded sales contract as a PDF, written by hand so it runs in the Worker (no Node
 * APIs, no dependency): A4 pages of text in the standard Helvetica fonts, a brand-blue header band
 * with the Hedgile mark, numbered clauses, signature lines and a footer with page numbers.
 */

/** The brand blue: the `--brand` token in src/styles/app.css (a test keeps the two equal). */
export const BRAND_HEX = '#2f6db5';

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 50;
const BAND_H = 78;
const FOOTER_Y = 32;
const BODY_SIZE = 10.5;
const LINE_H = 14.5;
const BODY_W = PAGE_W - 2 * MARGIN;

// Helvetica glyph widths (1/1000 em) for ASCII 32..126, from the Adobe core font metrics.
// prettier-ignore
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

function glyphWidth(ch: string): number {
  const code = ch.charCodeAt(0);
  return code >= 32 && code <= 126 ? (HELVETICA[code - 32] ?? 556) : 556;
}

function textWidth(text: string, size: number, bold = false): number {
  let units = 0;
  for (const ch of text) units += glyphWidth(ch);
  return ((units * (bold ? 1.06 : 1)) / 1000) * size;
}

/** Characters WinAnsi (the PDF's text encoding here) cannot show become '?'; the rest of Latin-1 and a few typographic marks are kept. */
const WIN_ANSI_EXTRA: Record<string, number> = {
  '€': 0x80,
  '–': 0x96,
  '—': 0x97,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
};

function encode(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFC')) {
    const code = ch.charCodeAt(0);
    const mapped = WIN_ANSI_EXTRA[ch] ?? (code >= 32 && code <= 255 && code !== 127 ? code : 63);
    const c = String.fromCharCode(mapped);
    out += c === '(' || c === ')' || c === '\\' ? `\\${c}` : c;
  }
  return out;
}

function wrap(text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && textWidth(candidate, size) > width) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    lines.push(line);
  }
  return lines;
}

function rgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const part = (shift: number) => (((n >> shift) & 255) / 255).toFixed(3).replace(/\.?0+$/, '');
  return `${part(16)} ${part(8)} ${part(0)}`;
}

export interface ContractDocument {
  contractNumber: string;
  /** ISO date the contract counts for. */
  postingDate: string;
  /** Who the buyer is, as one line. */
  customer: string;
  clauses: ReadonlyArray<{ title: string; text: string }>;
}

class Page {
  readonly ops: string[] = [];
  text(
    x: number,
    y: number,
    str: string,
    size: number,
    opts: { bold?: boolean; color?: string } = {}
  ) {
    this.ops.push(
      `BT /${opts.bold ? 'F2' : 'F1'} ${size} Tf ${opts.color ?? '0.067 0.094 0.153'} rg ${x.toFixed(2)} ${y.toFixed(2)} Td (${encode(str)}) Tj ET`
    );
  }
  rect(x: number, y: number, w: number, h: number, color: string) {
    this.ops.push(`${color} rg ${x} ${y} ${w} ${h} re f`);
  }
  line(x1: number, y1: number, x2: number, y2: number, color = '0.82 0.84 0.87') {
    this.ops.push(`${color} RG 0.6 w ${x1} ${y1} m ${x2} ${y2} l S`);
  }
}

/** Lay the contract out on pages. */
function layout(doc: ContractDocument): Page[] {
  const brand = rgb(BRAND_HEX);
  const pages: Page[] = [];
  let page = new Page();
  pages.push(page);

  // Brand band with the Hedgile mark (white square with a blue H) and the wordmark.
  page.rect(0, PAGE_H - BAND_H, PAGE_W, BAND_H, brand);
  page.rect(MARGIN, PAGE_H - BAND_H + 21, 36, 36, '1 1 1');
  page.text(MARGIN + 10.5, PAGE_H - BAND_H + 30.5, 'H', 22, { bold: true, color: brand });
  page.text(MARGIN + 48, PAGE_H - BAND_H + 31, 'Hedgile', 24, { bold: true, color: '1 1 1' });
  const title = `Sales contract ${doc.contractNumber}`;
  page.text(PAGE_W - MARGIN - textWidth(title, 13, true), PAGE_H - BAND_H + 33, title, 13, {
    bold: true,
    color: '1 1 1',
  });

  let y = PAGE_H - BAND_H - 34;
  page.text(MARGIN, y, 'Date', 9, { color: '0.294 0.333 0.388' });
  page.text(MARGIN + 60, y, doc.postingDate, BODY_SIZE);
  y -= LINE_H + 2;
  page.text(MARGIN, y, 'Buyer', 9, { color: '0.294 0.333 0.388' });
  for (const l of wrap(doc.customer, BODY_SIZE, BODY_W - 60)) {
    page.text(MARGIN + 60, y, l, BODY_SIZE);
    y -= LINE_H;
  }
  y -= 8;
  page.line(MARGIN, y, PAGE_W - MARGIN, y);
  y -= 24;

  const ensure = (needed: number) => {
    if (y - needed >= FOOTER_Y + 24) return;
    page = new Page();
    pages.push(page);
    y = PAGE_H - MARGIN;
  };

  doc.clauses.forEach((clause, i) => {
    const lines = wrap(clause.text, BODY_SIZE, BODY_W);
    ensure(LINE_H * 2 + 6);
    page.text(MARGIN, y, `${i + 1}. ${clause.title}`, 11.5, { bold: true, color: brand });
    y -= LINE_H + 2;
    for (const l of lines) {
      ensure(LINE_H);
      page.text(MARGIN, y, l, BODY_SIZE);
      y -= LINE_H;
    }
    y -= 10;
  });

  ensure(90);
  y -= 30;
  const half = (BODY_W - 40) / 2;
  page.line(MARGIN, y, MARGIN + half, y, '0.3 0.3 0.3');
  page.line(MARGIN + half + 40, y, MARGIN + BODY_W, y, '0.3 0.3 0.3');
  page.text(MARGIN, y - 13, 'For Hedgile (seller)', 9, { color: '0.294 0.333 0.388' });
  page.text(MARGIN + half + 40, y - 13, 'For the buyer', 9, { color: '0.294 0.333 0.388' });

  pages.forEach((p, i) => {
    p.line(MARGIN, FOOTER_Y + 12, PAGE_W - MARGIN, FOOTER_Y + 12);
    p.text(MARGIN, FOOTER_Y, `Hedgile  |  Sales contract ${doc.contractNumber}`, 8, {
      color: '0.294 0.333 0.388',
    });
    const label = `Page ${i + 1} of ${pages.length}`;
    p.text(PAGE_W - MARGIN - textWidth(label, 8), FOOTER_Y, label, 8, {
      color: '0.294 0.333 0.388',
    });
  });
  return pages;
}

/** The finished PDF file. Throws nothing for odd characters: they are replaced by '?'. */
export function renderContractPdf(doc: ContractDocument): Uint8Array {
  const pages = layout(doc);
  const objects: string[] = [];
  // 1 catalog, 2 page tree, 3 regular font, 4 bold font, 5 info, then a page + content per page.
  const pageIds = pages.map((_, i) => 6 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objects[5] = `<< /Title (${encode(`Sales contract ${doc.contractNumber}`)}) /Producer (Hedgile) /Creator (Hedgile) >>`;
  pages.forEach((p, i) => {
    const id = 6 + i * 2;
    const stream = p.ops.join('\n');
    objects[id] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${id + 1} 0 R >>`;
    objects[id + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });

  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) {
    out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  // Every character is below 256, so one char is one byte and the offsets above are byte offsets.
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
  return bytes;
}
