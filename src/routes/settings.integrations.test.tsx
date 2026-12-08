// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { SECRETS } from '../test/secrets';
import { call, seedOrgWithUser, signedInCookie, testApp } from '../test/context';
import type { IntegrationsView } from '../integrations/integrations';
import { EMAIL_NOT_CONFIGURED_NOTE, NO_AI_KEY_NOTE } from '../integrations/integrations';
import Integrations from './settings.integrations';

afterEach(cleanup);

const working: IntegrationsView = {
  connector: {
    url: 'https://hedgile.test/mcp',
    clientIdSet: true,
    clientId: 'cli_connector',
    configured: true,
  },
  laimonId: {
    issuer: 'https://id.laimon.test',
    issuerSet: true,
    clientIdSet: true,
    clientId: 'cli_web',
  },
  storage: { status: 'working' },
  email: { configured: false, note: EMAIL_NOT_CONFIGURED_NOTE },
  anthropic: { keySet: false, note: NO_AI_KEY_NOTE },
};

function renderPage(view: IntegrationsView) {
  const router = createMemoryRouter([{ path: '/', Component: Integrations, loader: () => view }], {
    initialEntries: ['/'],
  });
  return render(<RouterProvider router={router} />);
}

describe('the Integrations page', () => {
  it('AC1: shows set / not set or working / failing for each integration', async () => {
    renderPage(working);
    const connector = within(await screen.findByRole('region', { name: 'Claude connector' }));
    expect(connector.getByText('https://hedgile.test/mcp')).toBeInTheDocument();
    expect(connector.getByText('Switched on')).toBeInTheDocument();
    const laimonId = within(screen.getByRole('region', { name: 'LaimonID web client' }));
    expect(laimonId.getAllByText('Set')).toHaveLength(2);
    expect(
      within(screen.getByRole('region', { name: 'Document storage' })).getByText('Working')
    ).toBeInTheDocument();
    const email = within(screen.getByRole('region', { name: 'Email' }));
    expect(email.getByText('Not configured')).toBeInTheDocument();
    expect(email.getByText(/only logged/)).toBeInTheDocument();
    const ai = within(screen.getByRole('region', { name: 'Anthropic API key' }));
    expect(ai.getByText('Not set')).toBeInTheDocument();
    expect(ai.getByText(/No AI key on purpose/)).toBeInTheDocument();
  });

  it('AC1: shows Failing with the error when storage fails', async () => {
    renderPage({ ...working, storage: { status: 'failing', error: 'bucket unavailable' } });
    const storage = within(await screen.findByRole('region', { name: 'Document storage' }));
    expect(storage.getByText('Failing')).toBeInTheDocument();
    expect(storage.getByText('bucket unavailable')).toBeInTheDocument();
  });

  it('AC1: shows Not set and Not configured when the settings are missing', async () => {
    renderPage({
      ...working,
      connector: {
        url: 'https://hedgile.test/mcp',
        clientIdSet: false,
        clientId: null,
        configured: false,
      },
      laimonId: { issuer: null, issuerSet: false, clientIdSet: false, clientId: null },
    });
    const connector = within(await screen.findByRole('region', { name: 'Claude connector' }));
    expect(connector.getByText('Not configured')).toBeInTheDocument();
    expect(connector.getByText('Not set')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'LaimonID web client' })).getAllByText('Not set')
    ).toHaveLength(2);
  });

  it('AC3: no secret value appears in the rendered page built from the real API response', async () => {
    const t = await testApp({
      env: { ...SECRETS, LAIMON_ID_CONNECTOR_CLIENT_ID: 'cli_connector' },
    });
    await seedOrgWithUser(t.db, {
      orgId: 'org_hedgile',
      orgName: 'Hedgile',
      userId: 'u_admin',
      email: 'admin@x.test',
      role: 'admin',
    });
    const cookie = await signedInCookie(t.env, 'u_admin', 'org_hedgile');
    const res = await call(t.app, t.env, 'GET', '/api/integrations', { cookie });
    const view = (await res.json()) as IntegrationsView;
    const { container } = renderPage(view);
    await screen.findByRole('region', { name: 'Email' });
    const shown = `${container.innerHTML}\n${document.body.textContent}`;
    for (const secret of Object.values(SECRETS)) expect(shown).not.toContain(secret);
    expect(
      within(screen.getByRole('region', { name: 'Anthropic API key' })).getByText('Set')
    ).toBeInTheDocument();
  });
});
