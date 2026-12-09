import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '..', '..', 'src/styles/app.css'), 'utf8');

/** The text of the first `@media (max-width: 760px)` block that mentions the home grid. */
function homeNarrowBlock(): string {
  const starts = [...css.matchAll(/@media \(max-width: 760px\) \{/g)].map((m) => m.index ?? 0);
  for (const start of starts) {
    let depth = 0;
    for (let i = css.indexOf('{', start); i < css.length; i += 1) {
      if (css[i] === '{') depth += 1;
      if (css[i] === '}') depth -= 1;
      if (depth === 0) {
        const block = css.slice(start, i + 1);
        if (block.includes('.home__grid')) return block;
        break;
      }
    }
  }
  throw new Error('no 760px rule for the home grid');
}

function rule(source: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(source);
  if (!match?.[1]) throw new Error(`no rule for ${selector}`);
  return match[1];
}

describe('the home page layout', () => {
  it('AC9 below 760 px every block stacks in one column', () => {
    const narrow = homeNarrowBlock();
    expect(rule(narrow, '.home__grid')).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    // The wide blocks stop spanning two columns, or they would add an implicit second one.
    expect(rule(narrow, '.home-card--wide')).toMatch(/grid-column:\s*auto/);
    expect(rule(narrow, '.home__starts')).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    // Above it the grid is columns of at least 300 px and the wide blocks span two.
    expect(rule(css, '.home__grid')).toMatch(/repeat\(auto-fit,\s*minmax\(300px,\s*1fr\)\)/);
    expect(rule(css, '.home-card--wide')).toMatch(/grid-column:\s*span 2/);
  });

  it('AC9 nothing can force a horizontal scrollbar: cards and rows may shrink and wrap', () => {
    expect(rule(css, '.home')).toMatch(/min-width:\s*0/);
    expect(rule(css, '.home-card')).toMatch(/min-width:\s*0/);
    expect(rule(css, '.home-card')).toMatch(/box-sizing:\s*border-box/);
    expect(rule(css, '.home-card__head')).toMatch(/flex-wrap:\s*wrap/);
    expect(rule(css, '.home-activity__row')).toMatch(/flex-wrap:\s*wrap/);
    expect(rule(css, '.home-activity__what')).toMatch(/overflow-wrap:\s*anywhere/);
    expect(rule(css, '.home-tiles')).toMatch(/minmax\(0,\s*1fr\)/);
    // No fixed width on a home block.
    const home = css.slice(
      css.indexOf('/* Home page (src/routes/home.tsx) */'),
      css.indexOf('/* Laimon */')
    );
    expect(home).not.toMatch(/(^|[^-])width:\s*\d+px/m);
  });
});
