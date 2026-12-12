import { useState, type ReactNode } from 'react';
import type { DocumentInfo } from '../contracts/documents';

interface DocumentViewerProps {
  documents: DocumentInfo[];
  /** The extracted data, shown next to the document. */
  children: ReactNode;
  /** The document open first (default: the first one), e.g. the one just attached. */
  initialId?: string;
}

/**
 * The extracted data on one side and the attached PDF on the other, so a figure can be checked
 * against its source. With several documents, a picker chooses which one is open.
 */
export function DocumentViewer({ documents, children, initialId }: DocumentViewerProps) {
  const [selected, setSelected] = useState(initialId ?? documents[0]?.id ?? '');
  const current = documents.find((d) => d.id === selected) ?? documents[0];
  return (
    <div className="doc-split">
      <div className="doc-split__data">{children}</div>
      <div className="doc-split__document">
        {current ? (
          <>
            {documents.length > 1 && (
              <label>
                Document
                <select value={current.id} onChange={(e) => setSelected(e.target.value)}>
                  {documents.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.filename}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <iframe
              className="doc-viewer"
              title={current.filename}
              src={`/attachments/${encodeURIComponent(current.id)}`}
            />
          </>
        ) : (
          <p className="muted">No document attached.</p>
        )}
      </div>
    </div>
  );
}
