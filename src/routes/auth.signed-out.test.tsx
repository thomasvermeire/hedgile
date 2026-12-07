// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import SignedOut from './auth.signed-out';

afterEach(cleanup);

function renderAt(url: string) {
  const router = createMemoryRouter([{ path: '/auth/signed-out', element: <SignedOut /> }], {
    initialEntries: [url],
  });
  render(<RouterProvider router={router} />);
}

describe('signed-out page', () => {
  it('says you are signed out, with a LaimonID sign-in link', () => {
    renderAt('/auth/signed-out');
    expect(screen.getByRole('heading', { name: 'You are signed out' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in with LaimonID' }).getAttribute('href')).toBe(
      '/auth/login'
    );
  });

  it('explains no access', () => {
    renderAt('/auth/signed-out?reason=no-access');
    expect(screen.getByRole('heading', { name: 'No access yet' })).toBeTruthy();
  });

  it('explains an error', () => {
    renderAt('/auth/signed-out?reason=error');
    expect(screen.getByRole('heading', { name: 'Sign-in did not work' })).toBeTruthy();
  });
});
