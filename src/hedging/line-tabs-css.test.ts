import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '..', '..', 'src/styles/app.css'), 'utf8');
/** The style sheet without comments, so a comment never sticks to the selector after it. */
const rulesText = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Every declaration block whose selector list names `selector` exactly, joined. */
function rulesFor(selector: string): string {
  const blocks = [...rulesText.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) =>
    (m[1] ?? '')
      .split(',')
      .map((s) => s.trim())
      .includes(selector)
  );
  if (blocks.length === 0) throw new Error(`no rule for ${selector}`);
  return blocks.map((m) => m[2]).join(';');
}

/** The value of a property in the rules of a selector (the last one wins). */
function valueOf(selector: string, property: string): string | undefined {
  const found = [
    ...rulesFor(selector).matchAll(new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+)`, 'g')),
  ];
  return found.at(-1)?.[1]?.trim();
}

describe('contract line tabs CSS', () => {
  it('AC4 the table scrolls horizontally inside its card, which may shrink below the table width', () => {
    expect(valueOf('.line-tab__scroll', 'overflow-x')).toBe('auto');
    expect(valueOf('.line-tab__scroll', 'max-width')).toBe('100%');
    for (const selector of [
      '.line-tab__scroll',
      '.line-tab__section',
      '.rv-card--wide',
      '.rv-card--wide .rv-card__body',
      ".record-page [role='tabpanel']",
    ]) {
      expect(valueOf(selector, 'min-width')).toBe('0');
    }
    // the table keeps a readable width instead of squeezing its columns
    expect(valueOf('.line-tab__table', 'min-width')).toMatch(/^\d+px$/);
  });

  it('AC4 dates and chips never wrap, and no chip is positioned over the text', () => {
    for (const selector of [
      '.line-tab__date',
      '.line-tab__dates',
      '.line-tab__dates .posting-dates',
      '.line-tab__chip',
      '.line-tab__table .badge',
      '.line-tab__source',
    ]) {
      expect(valueOf(selector, 'white-space')).toBe('nowrap');
    }
    expect(valueOf('.line-tab__dates .posting-dates', 'flex-wrap')).toBe('nowrap');
    for (const selector of ['.line-tab__chip', '.line-tab__table .badge']) {
      expect(valueOf(selector, 'position')).toBe('static');
    }
    expect(valueOf('.line-tab__chip', 'display')).toBe('inline-block');
    // nothing in the block of the line tabs uses absolute positioning
    const start = css.indexOf('/* Contract line tabs');
    const block = css.slice(start, css.indexOf('/*', start + 2));
    expect(start).toBeGreaterThan(-1);
    expect(block).not.toMatch(/position\s*:\s*(absolute|fixed)/);
    expect(rulesFor('.badge')).not.toMatch(/position\s*:\s*(absolute|fixed)/);
  });

  it('AC8 subtotal and total rows are vertically centred so the status chip lines up with the figures', () => {
    for (const selector of [
      '.line-tab__subtotal th',
      '.line-tab__subtotal td',
      '.line-tab__total th',
      '.line-tab__total td',
    ]) {
      expect(valueOf(selector, 'vertical-align')).toBe('middle');
    }
    expect(valueOf('.line-tab__toggle', 'align-items')).toBe('center');
    // detail rows keep the table's top alignment (two-line cells)
    expect(valueOf('.line-tab__table td', 'vertical-align')).toBe('top');
  });
});
