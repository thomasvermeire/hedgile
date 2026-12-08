import { useLoaderData } from 'react-router';
import type { IntegrationsView } from '../integrations/integrations';
import { api } from '../web/api';

export const handle = { title: 'Integrations · Settings · Hedgile' };

export async function loader() {
  return api.get<IntegrationsView>('/integrations');
}

function Badge({ on, yes, no }: { on: boolean; yes: string; no: string }) {
  return <span className={on ? 'badge badge--on' : 'badge badge--off'}>{on ? yes : no}</span>;
}

export default function Integrations() {
  const view = useLoaderData<typeof loader>();
  return (
    <>
      <p className="breadcrumb">Settings</p>
      <h1>Integrations</h1>
      <p className="muted">
        What this deployment is connected to. Secrets are never shown, only whether they are set.
      </p>

      <section className="panel-form" aria-label="Claude connector">
        <h2>Claude connector</h2>
        <p>
          Address: <code>{view.connector.url}</code>
        </p>
        <p>
          Connector client id (LaimonID):{' '}
          <Badge on={view.connector.clientIdSet} yes="Set" no="Not set" />
          {view.connector.clientId && <code> {view.connector.clientId}</code>}
        </p>
        <p>
          <Badge on={view.connector.configured} yes="Switched on" no="Not configured" />
        </p>
      </section>

      <section className="panel-form" aria-label="LaimonID web client">
        <h2>LaimonID web client</h2>
        <p>
          Issuer: <Badge on={view.laimonId.issuerSet} yes="Set" no="Not set" />
          {view.laimonId.issuer && <code> {view.laimonId.issuer}</code>}
        </p>
        <p>
          Client id: <Badge on={view.laimonId.clientIdSet} yes="Set" no="Not set" />
          {view.laimonId.clientId && <code> {view.laimonId.clientId}</code>}
        </p>
      </section>

      <section className="panel-form" aria-label="Document storage">
        <h2>Document storage</h2>
        <p>Specimen PDFs and uploads. Checked now, every time this page opens.</p>
        <p>
          {view.storage.status === 'working' ? (
            <span className="badge badge--on">Working</span>
          ) : (
            <>
              <span className="badge badge--failing">Failing</span>{' '}
              <span>{view.storage.error}</span>
            </>
          )}
        </p>
      </section>

      <section className="panel-form" aria-label="Email">
        <h2>Email</h2>
        <p>
          <Badge on={view.email.configured} yes="Configured" no="Not configured" />
        </p>
        <p className="muted">{view.email.note}</p>
      </section>

      <section className="panel-form" aria-label="Anthropic API key">
        <h2>Anthropic API key (Laimon)</h2>
        <p>
          <Badge on={view.anthropic.keySet} yes="Set" no="Not set" />
        </p>
        <p className="muted">{view.anthropic.note}</p>
      </section>
    </>
  );
}
