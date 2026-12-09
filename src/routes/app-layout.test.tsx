// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { buildMenu } from '../navigation/menu';
import type { SessionInfo } from '../navigation/session';
import { AuthCard } from '../ui/AuthCard';
import AppLayout from './app-layout';

afterEach(cleanup);

const css = readFileSync('src/styles/app.css', 'utf8');

function rule(selector: string): string {
  const escaped = selector.replace(/[.:-]/g, (c) => `\\${c}`);
  const m = new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`no rule ${selector}`);
  return m[1] ?? '';
}

const session: SessionInfo = {
  user: { id: 'usr_1', email: 'ann@example.com', name: 'Ann' },
  organisation: { id: 'org_1', name: 'Hedgile' },
  role: 'admin',
  testMode: false,
  version: { version: '0.3.9', commit: 'dev' },
  menu: buildMenu([], true),
  laimonEnabled: false,
};

async function renderShell(at: string) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <AppLayout />,
        loader: () => session,
        children: [
          { index: true, element: <h1>Home page</h1> },
          { path: '*', element: <h1>Some other page</h1> },
        ],
      },
    ],
    { initialEntries: [at] }
  );
  render(<RouterProvider router={router} />);
  await screen.findByRole('heading', { level: 1 });
  return router;
}

describe('sidebar logo', () => {
  it('AC1 clicking the logo on another page goes to / inside the app, without a full page load', async () => {
    const router = await renderShell('/process/purchasing/contracts');
    expect(screen.getByRole('heading', { name: 'Some other page' })).toBeInTheDocument();
    const logo = screen.getByRole('link', { name: 'Go to the home page' });
    await userEvent.click(logo);
    expect(await screen.findByRole('heading', { name: 'Home page' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    // the shell stayed mounted: the router changed the page, the browser did not load a new one
    expect(screen.getByRole('link', { name: 'Go to the home page' })).toBe(logo);
  });

  it('AC2 the logo link is named "Go to the home page" and works with Tab + Enter', async () => {
    const router = await renderShell('/market-data/metals');
    const link = screen.getByRole('link', { name: 'Go to the home page' });
    await userEvent.tab();
    expect(link).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'Home page' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });

  it('AC3 the large logo on the auth pages is still not a link', () => {
    const { container } = render(
      <AuthCard title="Signed out">
        <p>Bye</p>
      </AuthCard>
    );
    expect(screen.queryByRole('link')).toBeNull();
    const brand = container.querySelector('.brand--large');
    expect(brand?.tagName).toBe('DIV');
    expect(screen.getByRole('img', { name: 'Hedgile' })).toHaveAttribute(
      'src',
      '/hedgile-logo.png'
    );
  });

  it('AC4 the logo looks the same (same image and size, no underline) and shows a focus outline', async () => {
    await renderShell('/');
    const link = screen.getByRole('link', { name: 'Go to the home page' });
    expect(link).toHaveClass('brand');
    const img = link.querySelector('img.brand__logo');
    expect(img).toHaveAttribute('src', '/hedgile-logo.png');
    expect(rule('.brand__logo')).toContain('height: 44px');
    expect(rule('.brand--link')).toContain('text-decoration: none');
    expect(rule('.brand--link:focus-visible')).toContain('outline: 2px solid var(--brand)');
  });

  it("AC5 AppLayout's sidebar renders the logo as a link to /", async () => {
    await renderShell('/settings/general');
    const sidebar = document.querySelector('.shell__sidebar');
    const link = sidebar?.querySelector('a.brand');
    expect(link).not.toBeNull();
    expect(link).toHaveAttribute('href', '/');
    expect(link?.firstElementChild).toHaveAttribute('alt', 'Hedgile');
  });
});
