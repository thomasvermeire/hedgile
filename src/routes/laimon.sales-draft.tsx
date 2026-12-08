import { Bot } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useLoaderData, type LoaderFunctionArgs } from 'react-router';
import type { PartnerMatch } from '../laimon/partner-match.server';
import type { Partner } from '../partners/partners';
import type { Clause, RequiredField } from '../sales-drafts/essentials';
import { api, type FieldErrors } from '../web/api';

export const handle = { title: 'Sales contract draft · Hedgile' };

/** The draft as the API sends it (see src/sales-drafts/sales-drafts.server.ts). */
interface Draft {
  id: string;
  status: 'draft' | 'generated' | 'discarded';
  contractNumber: string | null;
  clauses: Clause[];
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  customer: Partner | null;
  postingDate: string;
  systemDate: string;
  backdated: boolean;
  missing: RequiredField[];
  attachmentId: string | null;
}

export async function loader({ params }: LoaderFunctionArgs): Promise<Draft> {
  const { draft } = await api.get<{ draft: Draft }>(`/sales-drafts/${params.draftId ?? ''}`);
  return draft;
}

export default function SalesDraftPage() {
  const initial = useLoaderData<Draft>();
  const [draft, setDraft] = useState(initial);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [match, setMatch] = useState<PartnerMatch | null>(null);
  const [wording, setWording] = useState<Record<string, string>>({});
  const [download, setDownload] = useState<string | null>(null);
  const base = `/sales-drafts/${draft.id}`;
  const open = draft.status === 'draft';

  async function run<T>(action: () => ReturnType<typeof api.post<T>>): Promise<T | null> {
    setBusy(true);
    setErrors({});
    try {
      const result = await action();
      if (!result.ok) {
        setErrors(result.errors);
        return null;
      }
      return result.data;
    } catch (e) {
      setErrors({ form: e instanceof Error ? e.message : 'Something went wrong' });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const content = input.trim();
    if (!content || busy) return;
    const result = await run<{ draft: Draft; customerMatch: PartnerMatch | null }>(() =>
      api.post(`${base}/messages`, { content })
    );
    if (result) {
      setInput('');
      setDraft(result.draft);
      setMatch(result.customerMatch);
      setWording({});
    }
  }

  async function chooseCustomer(partnerId: string) {
    const result = await run<{ draft: Draft }>(() => api.put(`${base}/customer`, { partnerId }));
    if (result) {
      setDraft(result.draft);
      setMatch(null);
      setWording({});
    }
  }

  async function createCustomer(proposal: object) {
    const created = await run<{ id: string }>(() =>
      api.post('/laimon/partner-proposals/confirm', { role: 'customer', ...proposal })
    );
    if (created) await chooseCustomer(created.id);
  }

  async function saveHeader(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const result = await run<{ draft: Draft }>(() =>
      api.put(`${base}/header`, {
        contractNumber: String(form.get('contractNumber') ?? ''),
        postingDate: String(form.get('postingDate') ?? ''),
      })
    );
    if (result) setDraft(result.draft);
  }

  async function saveWording() {
    const edits = Object.entries(wording).map(([id, text]) => ({ id, text }));
    if (!edits.length) return;
    const result = await run<{ draft: Draft }>(() =>
      api.put(`${base}/clauses`, { clauses: edits })
    );
    if (result) {
      setDraft(result.draft);
      setWording({});
    }
  }

  async function generate() {
    await saveWording();
    const result = await run<{ downloadUrl: string }>(() => api.post(`${base}/generate`));
    if (result) {
      setDownload(result.downloadUrl);
      setDraft({ ...draft, status: 'generated' });
    }
  }

  return (
    <>
      <p className="breadcrumb">
        <Bot aria-hidden="true" size={14} /> Laimon
      </p>
      <h1>Sales contract draft</h1>
      <p className="muted">
        Tell Laimon about the deal; it asks only for what is missing. Nothing becomes a contract
        until you check the wording and generate the PDF.
      </p>
      {errors.form && <p className="field__error">{errors.form}</p>}

      <section aria-label="Chat with Laimon">
        <ul className="sales-chat">
          {draft.messages.map((m, i) => (
            <li key={i} className={`sales-chat__turn sales-chat__turn--${m.role}`}>
              <strong>{m.role === 'user' ? 'You' : 'Laimon'}</strong> {m.content}
            </li>
          ))}
        </ul>
        {match?.status === 'ambiguous' && (
          <p>
            Which customer?{' '}
            {match.candidates.map((c) => (
              <button
                key={c.id}
                type="button"
                className="button"
                onClick={() => void chooseCustomer(c.id)}
              >
                {c.number} {c.name}
              </button>
            ))}
          </p>
        )}
        {match?.status === 'proposed' && (
          <p>
            <button
              type="button"
              className="button"
              onClick={() => void createCustomer(match.proposal)}
            >
              Create customer “{match.proposal.name}” and use it
            </button>
          </p>
        )}
        {open && (
          <form onSubmit={(e) => void send(e)} className="panel-form">
            <label htmlFor="sales-message">Your message to Laimon</label>
            <textarea
              id="sales-message"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              rows={3}
              disabled={busy}
            />
            <button type="submit" className="button button--primary" disabled={busy}>
              Send
            </button>
          </form>
        )}
      </section>

      <section aria-label="Contract details">
        <h2>Contract details</h2>
        <form onSubmit={(e) => void saveHeader(e)} className="panel-form">
          <fieldset disabled={!open || busy}>
            <div className="field">
              <label htmlFor="contractNumber">Contract number</label>
              <input
                id="contractNumber"
                name="contractNumber"
                defaultValue={draft.contractNumber ?? ''}
                placeholder="S118360"
              />
              {errors.contractNumber && <p className="field__error">{errors.contractNumber}</p>}
            </div>
            <div className="field">
              <label htmlFor="postingDate">Posting date</label>
              <input
                id="postingDate"
                name="postingDate"
                type="date"
                defaultValue={draft.postingDate}
              />
              {errors.postingDate && <p className="field__error">{errors.postingDate}</p>}
            </div>
            <button type="submit" className="button">
              Save details
            </button>
          </fieldset>
        </form>
        <p>
          Customer:{' '}
          <strong>
            {draft.customer ? `${draft.customer.number} ${draft.customer.name}` : 'not linked yet'}
          </strong>
          {draft.backdated && <span className="badge badge--backdated"> Backdated</span>}
        </p>
      </section>

      <section aria-label="Contract wording">
        <h2>Contract wording</h2>
        <p className="muted">
          Edit any clause in place; your wording is kept when Laimon updates the draft.
        </p>
        {draft.clauses.map((clause, i) => (
          <div key={clause.id} className="field">
            <label htmlFor={`clause-${clause.id}`}>
              {i + 1}. {clause.title}
              {clause.edited && ' (edited)'}
            </label>
            <textarea
              id={`clause-${clause.id}`}
              rows={3}
              disabled={!open || busy}
              value={wording[clause.id] ?? clause.text}
              onChange={(e) => setWording({ ...wording, [clause.id]: e.target.value })}
            />
          </div>
        ))}
        {open && (
          <div className="form-actions">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void saveWording()}
            >
              Save wording
            </button>
            <button
              type="button"
              className="button button--primary"
              disabled={busy || draft.missing.length > 0}
              onClick={() => void generate()}
            >
              Generate PDF
            </button>
          </div>
        )}
        {(download || draft.attachmentId) && (
          <p className="notice">
            PDF generated:{' '}
            <a href={download ?? `/attachments/${draft.attachmentId}`}>
              {draft.contractNumber ?? 'download'}.pdf
            </a>
          </p>
        )}
      </section>
    </>
  );
}
