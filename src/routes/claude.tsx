import { useState } from 'react';
import { Link, useLoaderData } from 'react-router';
import { z } from 'zod';
import { CONNECTOR_PATH, helpTopic, renderPrompt } from '../help/help';
import { api } from '../web/api';

export const handle = { title: 'Claude · Hedgile' };

const statusSchema = z.object({ connectorUrl: z.string(), configured: z.boolean() });
const sessionSchema = z.object({
  user: z.object({ name: z.string().nullable(), email: z.string() }),
});

export async function loader() {
  const [status, session] = await Promise.all([
    api.get<unknown>('/claude/status'),
    api.get<unknown>('/session'),
  ]);
  return { status: statusSchema.parse(status), user: sessionSchema.parse(session).user };
}

/** A button that copies `text` to the clipboard and says so. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
  }
  return (
    <button type="button" className="button" aria-label={label} onClick={() => void copy()}>
      {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy'}
    </button>
  );
}

/** The Claude page: connector address, status, setup steps, starter prompts, reconnect hint. */
export default function ClaudePage() {
  const { status, user } = useLoaderData<typeof loader>();
  const connect = helpTopic('connect');
  const claude = helpTopic('claude');
  if (!connect || !claude) throw new Error('The help source lacks the connect or claude topic');
  const connectorUrl = `${window.location.origin}${CONNECTOR_PATH}`;
  const userName = user.name ?? user.email;
  const reconnect = claude.paragraphs[claude.paragraphs.length - 1];
  const intro = claude.paragraphs.slice(0, -1);
  return (
    <>
      <h1>Claude</h1>
      <p>{connect.paragraphs[0]}</p>
      {intro.map((p) => (
        <p key={p}>{p}</p>
      ))}
      <p>
        Have a PDF for Claude to read? <Link to="/laimon/documents/new">Upload a new document</Link>
        .
      </p>

      <section className="panel-form" aria-label="Connector address" data-tour="claude-url">
        <h2>Connector address</h2>
        <div className="copy-row">
          <code>{connectorUrl}</code>
          <CopyButton text={connectorUrl} label="Copy connector address" />
        </div>
        <p data-tour="claude-status">
          <span className={status.configured ? 'badge badge--on' : 'badge badge--off'}>
            {status.configured ? 'Switched on' : 'Not configured'}
          </span>{' '}
          {connect.paragraphs[1]}
        </p>
      </section>

      <section className="panel-form" aria-label="Setup steps" data-tour="claude-steps">
        <h2>{connect.title}</h2>
        <ol>
          {connect.bullets.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>

      <section className="panel-form" aria-label="Starter prompts" data-tour="claude-prompts">
        <h2>Starter prompts</h2>
        {(claude.prompts ?? []).map((prompt) => {
          const text = renderPrompt(prompt, userName);
          return (
            <div key={prompt.id}>
              <p>
                <strong>{prompt.label}</strong>
              </p>
              <div className="copy-row">
                <code>{text}</code>
                <CopyButton text={text} label={`Copy prompt: ${prompt.label}`} />
              </div>
            </div>
          );
        })}
      </section>

      <section className="panel-form" aria-label="What Claude can do">
        <h2>{claude.title}</h2>
        <ul>
          {claude.bullets.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      </section>

      <p className="muted" data-tour="claude-reconnect">
        {reconnect}
      </p>
    </>
  );
}
