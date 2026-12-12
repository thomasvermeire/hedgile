import { ArrowRight, Check, Upload } from 'lucide-react';
import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { Link, useLoaderData, useRevalidator } from 'react-router';
import { fileProblem } from '../laimon/DraftFileDrop';
import {
  documentAction,
  draftUrl,
  isSettled,
  POLL_MS,
  readLine,
  type DocumentStatus,
} from '../laimon/document-state';
import { NewDocumentArt } from '../laimon/NewDocumentArt';
import { api } from '../web/api';

export const handle = { title: 'New document · Hedgile' };

export interface WaitingDocument {
  id: string;
  filename: string;
  size: number | null;
  uploadedBy: string | null;
  uploadedByYou: boolean;
  uploadedAt: string;
}

/** A document read into a draft (by Claude or Laimon) that still waits to be checked and confirmed. */
export interface DraftedDocument extends WaitingDocument {
  kind: string;
  kindLabel: string;
  /** False for a draft made from a PDF in the chat: the PDF is attached on the draft page. */
  hasFile: boolean;
}

export interface DocumentsData {
  documents: WaitingDocument[];
  drafted?: DraftedDocument[];
}

export async function loader(): Promise<DocumentsData> {
  return api.get<DocumentsData>('/laimon/documents');
}

/** The sentence the person pastes into claude.ai (the connector must be on in that chat). */
export function documentSentence(id: string): string {
  return `Read document ${id} in Hedgile and draft it.`;
}

export function formatSize(bytes: number | null): string {
  if (bytes === null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** "10 min ago", "yesterday" or the date: only for the waiting list. */
export function whenText(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60000);
  if (!Number.isFinite(minutes) || minutes < 0) return iso.slice(0, 10);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

type Mode = 'idle' | 'over' | 'uploading' | 'done';
interface Uploaded {
  id: string;
  filename: string;
  size: number;
}

/** The first file of a drop: from `files`, or from `items` where a browser fills only those. */
export function droppedFile(data: DataTransfer | null): File | undefined {
  if (!data) return undefined;
  if (data.files && data.files.length > 0) return data.files[0];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === 'file') {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return undefined;
}

/** New document: upload a PDF once; Claude fetches it through the connector and drafts it. */
export default function NewDocument() {
  const { documents, drafted = [] } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();

  // While something waits for Claude, load the lists again every few seconds and when the person comes back
  // to this tab (from claude.ai), so a document Claude has read moves to "Drafted" with its link, no reload.
  const waiting = documents.length > 0;
  const { revalidate, state: revalidation } = revalidator;
  const idle = revalidation === 'idle';
  useEffect(() => {
    if (!waiting || !idle) return;
    const look = () => {
      if (document.visibilityState !== 'hidden') void revalidate();
    };
    const timer = window.setTimeout(look, POLL_MS);
    window.addEventListener('focus', look);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', look);
    };
  }, [waiting, idle, revalidate]);
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>('idle');
  const [error, setError] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<Uploaded | null>(null);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [status, setStatus] = useState<DocumentStatus | null>(null);

  // While the page shows an uploaded document, ask where it stands, so the button follows the draft
  // (read by Claude, read again, confirmed) without a reload. A closed draft stops the asking.
  const watching = mode === 'done' ? uploaded?.id : undefined;
  const settled = status !== null && isSettled(status.state);
  useEffect(() => {
    if (!watching || settled) return;
    let stopped = false;
    const ask = async () => {
      try {
        const res = await fetch(`/api/laimon/documents/${encodeURIComponent(watching)}`, {
          credentials: 'same-origin',
        });
        if (!res.ok || stopped) return;
        const next = (await res.json()) as DocumentStatus;
        if (!stopped && next.id === watching) setStatus(next);
      } catch {
        // Offline for a moment: the next tick asks again.
      }
    };
    void ask();
    const timer = setInterval(() => void ask(), POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [watching, settled]);

  async function upload(file: File | undefined) {
    if (!file || mode === 'uploading') return;
    const problem = fileProblem(file);
    if (problem) {
      setError(problem);
      setMode('idle');
      return;
    }
    setError(null);
    setMode('uploading');
    try {
      const form = new FormData();
      form.set('file', file);
      const res = await fetch('/api/laimon/documents', {
        method: 'POST',
        credentials: 'same-origin',
        body: form,
      });
      const body = (await res.json().catch(() => null)) as {
        id?: string;
        filename?: string;
        issues?: Record<string, string>;
      } | null;
      if (!res.ok || !body?.id) {
        setError(
          body?.issues
            ? Object.values(body.issues).join(' ')
            : `Something went wrong (${res.status}). Nothing was saved.`
        );
        setMode('idle');
        return;
      }
      setUploaded({ id: body.id, filename: body.filename ?? file.name, size: file.size });
      setStatus(null);
      setCopy('idle');
      setMode('done');
      void revalidator.revalidate();
    } catch {
      setError('Could not reach Hedgile. Nothing was saved.');
      setMode('idle');
    } finally {
      if (input.current) input.current.value = '';
    }
  }

  // Safari gives dragleave no relatedTarget, so count enters and leaves instead of comparing targets.
  const depth = useRef(0);
  const enter = (event: DragEvent) => {
    event.preventDefault();
    depth.current += 1;
    setMode((m) => (m === 'idle' ? 'over' : m));
  };
  const over = (event: DragEvent) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    setMode((m) => (m === 'idle' ? 'over' : m));
  };
  const leave = () => {
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setMode((m) => (m === 'over' ? 'idle' : m));
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    depth.current = 0;
    setMode((m) => (m === 'over' ? 'idle' : m));
    const file = droppedFile(event.dataTransfer);
    if (!file) {
      // A link or an attachment dragged from a web page or mail carries no file: say so instead of doing nothing.
      setError(
        'That drop held no file. Save the PDF to your computer first, then drop it from Finder or use Browse files.'
      );
      return;
    }
    void upload(file);
  };

  async function copySentence() {
    if (!uploaded) return;
    try {
      await navigator.clipboard.writeText(documentSentence(uploaded.id));
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  }

  const hungry = mode === 'over';
  const action = uploaded
    ? documentAction(
        status && status.id === uploaded.id
          ? status
          : { id: uploaded.id, kind: 'document', state: 'unread', objectId: null }
      )
    : null;
  const readAt = status && status.id === uploaded?.id ? readLine(status) : null;
  return (
    <div className="newdoc">
      <p className="breadcrumb">
        Claude <span aria-hidden="true">/</span> <strong>New document</strong>
      </p>
      <header className="newdoc__head">
        <span className="eyebrow">Claude</span>
        <h1>Feed Hedgile a document</h1>
        <p>
          Drop a contract, invoice or certificate once. Claude reads it through the connector and
          drafts it, and you check every value before anything is saved.
        </p>
      </header>

      <div aria-live="polite" className="newdoc__live">
        {mode === 'uploading' && 'Uploading the PDF…'}
        {mode === 'done' && uploaded && `${uploaded.filename} uploaded`}
      </div>

      {mode !== 'done' && (
        <label
          htmlFor={inputId}
          className={`newdoc__zone${hungry ? ' is-over' : ''}${mode === 'uploading' ? ' is-busy' : ''}`}
          onDragEnter={enter}
          onDragOver={over}
          onDragLeave={leave}
          onDrop={drop}
        >
          <input
            id={inputId}
            ref={input}
            type="file"
            accept="application/pdf"
            className="visually-hidden"
            disabled={mode === 'uploading'}
            onChange={(e) => void upload(e.target.files?.[0])}
          />
          <NewDocumentArt hungry={hungry} />
          <div className="newdoc__zone-text">
            <span className="newdoc__zone-title">
              {mode === 'uploading'
                ? 'Storing your PDF…'
                : hungry
                  ? 'Let go, I’ve got it'
                  : 'Drop a PDF here'}
            </span>
            <span>
              {mode === 'uploading'
                ? 'One moment. Nothing is read yet.'
                : hungry
                  ? 'Hedgile stores it once. Claude does the reading.'
                  : 'or browse for it. Hedgile keeps the file; Claude reads it and drafts the values for you to check.'}
            </span>
          </div>
          {error && (
            <p role="alert" className="newdoc__error">
              {error}
            </p>
          )}
          <span className="newdoc__browse">
            <Upload aria-hidden="true" size={18} /> Browse files
          </span>
          <span className="newdoc__chips">
            {[
              'Purchase contract',
              'Provisional invoice',
              'Final invoice',
              'Certificate of inspection',
              'Certificate of analysis',
            ].map((kind) => (
              <span key={kind}>{kind}</span>
            ))}
          </span>
          <span className="newdoc__fine">
            PDF only · up to 10 MB · stored once, attached when you confirm
          </span>
        </label>
      )}

      {mode === 'done' && uploaded && (
        <section aria-label="Document received" className="newdoc__done">
          <div className="newdoc__confetti" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <span key={i} className={`newdoc__bit newdoc__bit--${i}`} />
            ))}
          </div>
          <div className="newdoc__done-head">
            <span className="newdoc__badge" aria-hidden="true">
              <Check size={30} strokeWidth={2.5} />
            </span>
            <div className="newdoc__done-title">
              <h2>Got it. Over to Claude.</h2>
              <span>
                {uploaded.filename} · {formatSize(uploaded.size)} · document{' '}
                <strong>{uploaded.id}</strong>
              </span>
            </div>
            <button type="button" className="button" onClick={() => setMode('idle')}>
              Add another
            </button>
          </div>
          <div className="newdoc__say">
            {action?.type === 'copy' ? (
              <>
                <span className="newdoc__label">Say this to Claude</span>
                <div className="newdoc__sentence">
                  <span>{documentSentence(uploaded.id)}</span>
                  <button
                    type="button"
                    className="button button--primary"
                    onClick={() => void copySentence()}
                  >
                    {copy === 'copied' ? 'Copied' : action.label}
                  </button>
                </div>
              </>
            ) : (
              <div className="newdoc__next">
                {action?.type === 'link' ? (
                  <Link className="button button--primary" to={action.href}>
                    {action.label}
                  </Link>
                ) : (
                  <span className="newdoc__state">{action?.label}</span>
                )}
              </div>
            )}
            <p role="status" className="newdoc__fine">
              {action?.type === 'copy' &&
                copy === 'failed' &&
                'Copying did not work here. Select the sentence and copy it.'}
              {readAt}
            </p>
          </div>
          <ol className="newdoc__steps">
            <li>
              <span className="newdoc__step-no">1</span>
              <strong>Open claude.ai</strong>
              <span>In the chat, + › Connectors › switch Hedgile on.</span>
            </li>
            <li>
              <span className="newdoc__step-no">2</span>
              <strong>Paste the sentence</strong>
              <span>Claude fetches the PDF, reads it and drafts it under your name.</span>
            </li>
            <li>
              <span className="newdoc__step-no">3</span>
              <strong>Check and confirm</strong>
              <span>Open the draft link Claude gives you. The PDF is already attached.</span>
            </li>
          </ol>
        </section>
      )}

      {drafted.length > 0 && (
        <section aria-label="Drafted, ready to check" className="newdoc__waiting">
          <div className="newdoc__waiting-head">
            <h2>Drafted, ready to check</h2>
            <span className="newdoc__count newdoc__count--ready">{drafted.length}</span>
          </div>
          <ul className="newdoc__cards">
            {drafted.map((d) => (
              <li key={d.id}>
                <span className="newdoc__pdf newdoc__pdf--ready" aria-hidden="true">
                  PDF
                </span>
                <div>
                  <span className="newdoc__card-name">{d.filename}</span>
                  <span className="newdoc__card-meta">
                    {d.kindLabel} · {d.id}
                    {d.hasFile ? '' : ' · PDF to attach'} · uploaded by{' '}
                    {d.uploadedByYou ? 'you' : (d.uploadedBy ?? 'someone')},{' '}
                    {whenText(d.uploadedAt)}
                  </span>
                </div>
                <Link
                  className="button button--primary newdoc__open"
                  to={draftUrl(d.id)}
                  aria-label={`Open draft ${d.filename}`}
                >
                  Open draft <ArrowRight aria-hidden="true" size={16} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Waiting for Claude" className="newdoc__waiting">
        <div className="newdoc__waiting-head">
          <h2>Waiting for Claude</h2>
          <span className="newdoc__count">{documents.length}</span>
        </div>
        {documents.length === 0 ? (
          <p className="muted">
            Nothing is waiting. Documents you upload show up here until Claude has read them.
          </p>
        ) : (
          <ul className="newdoc__cards">
            {documents.map((d) => (
              <li key={d.id}>
                <span className="newdoc__pdf" aria-hidden="true">
                  PDF
                </span>
                <div>
                  <span className="newdoc__card-name">{d.filename}</span>
                  <span className="newdoc__card-meta">
                    {d.id} · uploaded by {d.uploadedByYou ? 'you' : (d.uploadedBy ?? 'someone')},{' '}
                    {whenText(d.uploadedAt)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
