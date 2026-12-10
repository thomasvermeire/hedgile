import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '..', '..', 'src/styles/app.css'), 'utf8');

/** The declarations of every rule whose selector list names the selector (alone or in a list). */
function rules(selector: string): string {
  const found: string[] = [];
  for (const [, list, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (list ?? '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(',')
      .map((s) => s.trim());
    if (selectors.includes(selector)) found.push(body ?? '');
  }
  if (found.length === 0) throw new Error(`no rule for ${selector}`);
  return found.join('\n');
}

describe('the review mode Source panel', () => {
  it('B AC1: the panel and its column may shrink, so nothing goes past the card edge at any width', () => {
    expect(rules('.rv-side')).toMatch(/min-width:\s*0/);
    expect(rules('.rv-panel')).toMatch(/min-width:\s*0/);
    expect(rules('.rv-panel')).toMatch(/overflow-wrap:\s*anywhere/);
    expect(rules('.rv-panel')).toMatch(/box-sizing:\s*border-box/);
  });

  it('B AC2 and AC3: the file name, the value Laimon read and the quoted passage all wrap', () => {
    for (const selector of ['.rv-panel__file', '.rv-read', '.rv-quote']) {
      expect(rules(selector), selector).toMatch(/overflow-wrap:\s*anywhere/);
      expect(rules(selector), selector).toMatch(/min-width:\s*0/);
    }
  });
});
