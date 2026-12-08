// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccessView } from '../access/access';
import Access, { action } from './settings.access';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const view: AccessView = {
  people: [],
  pending: [
    {
      membershipId: 'mem_c',
      email: 'carol@x.test',
      role: 'admin',
      source: 'invitation',
      invitedAt: '2026-12-08T10:00:00.000Z',
      firstName: 'Carol',
      lastName: 'Ng',
    },
  ],
  configuration: { configuredAdminEmail: null },
};

interface Call {
  method: string;
  url: string;
  body: unknown;
}

function stubApi(respond: (call: Call) => Response): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit) => {
      const call: Call = {
        method: init.method ?? 'GET',
        url,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      };
      calls.push(call);
      return Promise.resolve(respond(call));
    })
  );
  return calls;
}

function renderPage() {
  const router = createMemoryRouter(
    [{ path: '/', Component: Access, loader: () => view, action }],
    { initialEntries: ['/'] }
  );
  return render(<RouterProvider router={router} />);
}

describe('the Access page: inviting', () => {
  it('AC1: an admin sees an Invite person action', async () => {
    renderPage();
    expect(await screen.findByRole('button', { name: 'Invite person' })).toBeInTheDocument();
  });

  it('AC2: the form asks for email, optional names and a role that defaults to Member', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Invite person' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Email')).toBeRequired();
    expect(within(dialog).getByLabelText('First name (optional)')).not.toBeRequired();
    expect(within(dialog).getByLabelText('Last name (optional)')).not.toBeRequired();
    expect(within(dialog).getByRole('combobox', { name: 'Role' })).toHaveValue('user');
    expect(within(dialog).getByRole('option', { name: 'Member' })).toBeInTheDocument();
    expect(within(dialog).getByRole('option', { name: 'Admin' })).toBeInTheDocument();
  });

  it('AC2: a field error from the server is shown next to the email field', async () => {
    stubApi(() =>
      Response.json(
        { error: 'invalid', issues: { email: 'Enter a valid email address' } },
        { status: 400 }
      )
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Invite person' }));
    await userEvent.type(screen.getByLabelText('Email'), 'nope@x');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
  });

  it('AC3: pending invitations show email, role and the invite date as 08 Dec 2026', async () => {
    renderPage();
    const region = within(await screen.findByRole('region', { name: 'Not signed in yet' }));
    expect(region.getByText(/carol@x.test/)).toBeInTheDocument();
    expect(region.getByText('Admin')).toBeInTheDocument();
    expect(region.getByText('08 Dec 2026')).toBeInTheDocument();
  });

  it('AC6: a 409 for an existing email is shown in the form', async () => {
    stubApi(() =>
      Response.json(
        {
          error: 'exists',
          issues: { email: 'This email is already a member or has been invited' },
        },
        { status: 409 }
      )
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Invite person' }));
    await userEvent.type(screen.getByLabelText('Email'), 'carol@x.test');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(await screen.findByText(/already a member or has been invited/)).toBeInTheDocument();
  });

  it('AC7: revoking asks for confirmation first, and Cancel sends nothing', async () => {
    const calls = stubApi(() => Response.json({ ok: true }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(/carol@x.test will no longer be able to sign in/)
    ).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Revoke invitation' })
    );
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ method: 'DELETE', url: '/api/access/invitations/mem_c' });
  });

  it('AC8: after inviting, the page says the email is not sent and offers the message with Copy', async () => {
    const message = {
      subject: 'You have been invited to Hedgile (Hedgile)',
      text: 'Open https://app.hedgile.com/ and sign in with LaimonID using this email address.',
    };
    const calls = stubApi(() =>
      Response.json({ id: 'mem_n', sent: false, message }, { status: 201 })
    );
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Invite person' }));
    await userEvent.type(screen.getByLabelText('Email'), 'new@x.test');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    const panel = within(await screen.findByRole('region', { name: 'Invitation message' }));
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: '/api/access/invitations',
      body: { email: 'new@x.test', role: 'user' },
    });
    expect(panel.getByText(/email is not sent yet/)).toBeInTheDocument();
    expect(panel.getByText(/sign in with LaimonID/)).toBeInTheDocument();
    await userEvent.click(panel.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('app.hedgile.com'));
  });
});
