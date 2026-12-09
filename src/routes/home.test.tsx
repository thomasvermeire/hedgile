// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import Home, { firstName, greeting } from './home';

afterEach(cleanup);

function renderHome() {
  const session = { user: { id: 'u1', email: 'thomas.vermeire@x.test', name: null } };
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <Outlet context={session} />,
        children: [
          { index: true, Component: Home, loader: () => ({ companies: 1, materials: 3 }) },
        ],
      },
    ],
    { initialEntries: ['/'] }
  );
  return render(<RouterProvider router={router} />);
}

describe('the home page', () => {
  it('greets by first name, taken from the name or else the email', () => {
    expect(firstName({ name: 'Anna Peeters', email: 'a@x.test' })).toBe('Anna');
    expect(firstName({ name: null, email: 'thomas.vermeire@x.test' })).toBe('Thomas');
    expect(firstName({ name: '  ', email: 'jan@x.test' })).toBe('Jan');
  });

  it('says good morning, afternoon or evening by the hour', () => {
    expect(greeting(8)).toBe('Good morning');
    expect(greeting(12)).toBe('Good afternoon');
    expect(greeting(18)).toBe('Good evening');
  });

  it('sends documents to Process › Documents, not to Laimon', async () => {
    renderHome();
    expect(await screen.findByRole('heading', { level: 1, name: /, Thomas$/ })).toBeTruthy();
    expect(screen.queryByText(/drop a document on Laimon/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Process › Documents' })).toHaveAttribute(
      'href',
      '/laimon/documents/new'
    );
    expect(screen.getByRole('link', { name: /Upload a document/ })).toHaveAttribute(
      'href',
      '/laimon/documents/new'
    );
  });

  it('keeps the counts, each linking to its list', async () => {
    renderHome();
    expect((await screen.findByRole('link', { name: /1\s*Companies/ })).getAttribute('href')).toBe(
      '/master-data/companies'
    );
    expect(screen.getByRole('link', { name: /3\s*Materials/ })).toHaveAttribute(
      'href',
      '/master-data/materials'
    );
  });
});
