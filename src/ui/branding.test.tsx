// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { buildMenu } from '../navigation/menu';
import { Sidebar } from '../navigation/Sidebar';
import { Brand } from './Brand';

afterEach(cleanup);

const css = readFileSync('src/styles/app.css', 'utf8');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

function rule(selector: string): string {
  const escaped = selector.replace(/\./g, '\\.');
  const m = new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`no rule ${selector}`);
  return m[1] ?? '';
}

describe('branding', () => {
  it('AC1: brand colours are defined once as tokens and the old green is gone', () => {
    const root = /:root \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(root).toContain('--brand: #2f6db5');
    expect(root).toContain('--brand-strong: #24578f');
    expect(root).toContain('--brand-soft: #eaf1fa');
    expect(root).toContain('--accent: #c0622e');
    const old = ['#0f5c4d', '#0a4237', '#e3f1ed', '#d9a441'];
    const sources = [...files('src'), ...files('public')].filter(
      (f) => !f.endsWith('branding.test.tsx')
    );
    for (const f of sources) {
      const text = readFileSync(f, 'utf8').toLowerCase();
      for (const c of old) expect(text, `${c} in ${f}`).not.toContain(c);
    }
    expect(css.match(/#2f6db5/gi)).toHaveLength(1);
  });

  it('AC2: the sidebar shows the Hedgile logo image, 44px high, as in the mock-ups', () => {
    const { container } = render(<Brand />);
    const logo = screen.getByRole('img', { name: 'Hedgile' });
    expect(logo).toHaveAttribute('src', '/hedgile-logo.png');
    expect(container.querySelector('.brand__mark')).toBeNull();
    expect(rule('.brand__logo')).toContain('height: 44px');
    const png = readFileSync('public/hedgile-logo.png');
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
  });

  it('AC3: active entry is light blue with blue text; locked stays grey with a lock', () => {
    const router = createMemoryRouter([{ path: '*', element: <Sidebar menu={buildMenu([])} /> }], {
      initialEntries: ['/'],
    });
    const { container } = render(<RouterProvider router={router} />);
    expect(container.querySelector('.nav__icon')).not.toBeNull();
    expect(container.querySelector('.nav__item--locked .lock')).not.toBeNull();
    expect(rule('.nav__item.is-active')).toContain('background: var(--brand-soft)');
    expect(rule('.nav__item.is-active')).toContain('color: var(--brand-strong)');
    expect(rule('.nav__item--locked')).toContain('color: var(--muted)');
    expect(rule('.nav__icon')).toContain('color: var(--brand)');
  });

  it('AC4: the Laimon button and primary buttons are blue pills', () => {
    expect(rule('.button')).toContain('border-radius: 999px');
    expect(rule('.button--primary')).toContain('background: var(--brand)');
    expect(rule('.laimon-toggle')).toContain('border-radius: 999px');
    expect(rule('.laimon-toggle')).toContain('background: var(--brand)');
  });
});
