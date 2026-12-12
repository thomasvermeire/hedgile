import { useRef, useState, type ChangeEvent } from 'react';
import { useRevalidator } from 'react-router';
import { api } from '../web/api';

/**
 * "+ Attach PDF" on a saved contract's Documents tab: the chosen file goes to the existing
 * `POST /api/documents` (objectType `contract`), then the page data reloads so the list and the
 * viewer show it. The tab sits inside the contract form, so the file input has no `name` (the
 * contract save never posts it) and stops its change event (attaching is not an unsaved change).
 */
export function AttachPdf({
  contractId,
  onAttached,
}: {
  contractId: string;
  /** Called with the new attachment's id before the page data reloads. */
  onAttached?: (id: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const revalidator = useRevalidator();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function attach(e: ChangeEvent<HTMLInputElement>) {
    e.stopPropagation();
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const form = new FormData();
    form.append('objectType', 'contract');
    form.append('objectId', contractId);
    form.append('file', file);
    setUploading(true);
    setError(null);
    try {
      const result = await api.upload<{ id: string }>('/documents', form);
      if (result.ok) {
        onAttached?.(result.data.id);
        await revalidator.revalidate();
      } else {
        setError(Object.values(result.errors).join(' ') || 'The PDF could not be attached.');
      }
    } catch {
      setError('The PDF could not be attached. Try again.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="attach-pdf">
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        aria-label="PDF to attach"
        onChange={(e) => void attach(e)}
      />
      <button
        type="button"
        className="button"
        disabled={uploading}
        onClick={() => input.current?.click()}
      >
        {uploading ? 'Uploading…' : '+ Attach PDF'}
      </button>
      {error && (
        <p className="field__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
