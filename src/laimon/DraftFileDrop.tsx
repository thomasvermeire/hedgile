import { FileUp } from 'lucide-react';
import { useId, useRef, useState, type DragEvent } from 'react';
import { MAX_PDF_BYTES } from './limits';

interface Props {
  /** The draft the PDF is attached to; leave out with `endpoint` for a new document. */
  draftId?: string;
  /** Where the file is posted; defaults to the draft's file endpoint. */
  endpoint?: string;
  hasFile?: boolean;
  fileName?: string;
  disabled?: boolean;
  /** Called after the server stored the file, with its answer. */
  onAttached: (result: Record<string, unknown>) => void;
}

/** What is wrong with the file before it is sent, or null. The server checks again, by content. */
export function fileProblem(file: File): string | null {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!isPdf) return 'Only PDF documents can be attached';
  if (file.size === 0) return 'The file is empty';
  if (file.size > MAX_PDF_BYTES) return 'The PDF is larger than 10 MB';
  return null;
}

/**
 * Drop a PDF here or browse for it: the file is stored for the draft and goes with the record when it is
 * confirmed. Once a PDF is attached, View PDF opens it and Replace PDF (or a drop) replaces it.
 */
export function DraftFileDrop({
  draftId = '',
  endpoint,
  hasFile = false,
  fileName = '',
  disabled,
  onAttached,
}: Props) {
  const inputId = useId();
  // With a PDF on a draft, the main action shows it; replacing it is the second one
  const viewUrl =
    hasFile && draftId && !endpoint
      ? `/api/laimon/drafts/${encodeURIComponent(draftId)}/file`
      : null;
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(file: File | undefined) {
    if (!file || disabled || busy) return;
    const problem = fileProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const form = new FormData();
      form.set('file', file);
      const res = await fetch(
        endpoint ?? `/api/laimon/drafts/${encodeURIComponent(draftId)}/file`,
        {
          method: 'POST',
          credentials: 'same-origin',
          body: form,
        }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
          issues?: Record<string, string>;
        } | null;
        setError(
          body?.issues
            ? Object.values(body.issues).join(' ')
            : `Something went wrong (${res.status})`
        );
        return;
      }
      onAttached((await res.json().catch(() => ({}))) as Record<string, unknown>);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    void send(event.dataTransfer.files[0]);
  }

  return (
    <div
      className={`dropzone${dragging ? ' is-dragging' : ''}`}
      data-testid="draft-file-drop"
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <FileUp aria-hidden="true" size={20} />
      <p>
        {hasFile
          ? `A PDF is attached (${fileName}). Drop another to replace it.`
          : endpoint
            ? 'Drop the PDF here. Claude fetches it from Hedgile, so you upload it only once.'
            : 'Drop the PDF here. It is attached to the record when you confirm.'}
      </p>
      {viewUrl ? (
        <div className="dropzone__actions">
          <a
            className="button button--primary"
            href={viewUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            View PDF
          </a>
          <label htmlFor={inputId} className="button">
            Replace PDF
          </label>
        </div>
      ) : (
        <label htmlFor={inputId} className="button">
          Browse for a PDF
        </label>
      )}
      <input
        id={inputId}
        ref={input}
        type="file"
        accept="application/pdf"
        className="visually-hidden"
        disabled={disabled || busy}
        onChange={(e) => void send(e.target.files?.[0])}
      />
      {busy && <p role="status">Attaching…</p>}
      {error && (
        <p role="alert" className="field__error">
          {error}
        </p>
      )}
    </div>
  );
}
