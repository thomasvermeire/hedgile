import { useRef, useState, type DragEvent } from 'react';
import { Form } from 'react-router';
import type { UploadReport } from './types';

interface Props {
  referenceId: string;
  /** The short name of the reference on the buttons: its code (MBLL), else its name. */
  referenceLabel: string;
  saving?: boolean;
  /** The outcome of the last upload on this page. */
  report?: UploadReport | null;
  errors?: Partial<Record<string, string>>;
}

function DownloadIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M12 3v12" />
      <path d="M7 10l5 5 5-5" />
      <path d="M5 21h14" />
    </svg>
  );
}

/** Download and upload of prices: this reference or every reference, in one file. */
export function PriceFilePanel({
  referenceId,
  referenceLabel,
  saving = false,
  report = null,
  errors = {},
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const query = (id: string | null) =>
    `/api/market-data/prices/download${id ? `?referenceId=${encodeURIComponent(id)}` : ''}`;

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    const files = event.dataTransfer.files;
    if (files.length > 0 && input.current) {
      input.current.files = files;
      setFileName(files[0]?.name ?? null);
    }
  }

  return (
    <section className="card mp-card" aria-label="Import and export">
      <h2 className="mp-card__title">Import and export</h2>
      <p className="mp-hint">Prices as CSV in the Metal Quote Table layout.</p>
      <div className="mp-downloads">
        <a className="mp-btn mp-btn--icon" href={query(referenceId)} download>
          <DownloadIcon />
          Download {referenceLabel}
        </a>
        <a className="mp-btn mp-btn--icon" href={query(null)} download>
          <DownloadIcon />
          Download all references
        </a>
      </div>
      <hr className="mp-rule" />
      <Form method="post" encType="multipart/form-data">
        <input type="hidden" name="intent" value="upload" />
        <label className="mp-drop" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
          <svg
            aria-hidden="true"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M12 21V9" />
            <path d="M7 14l5-5 5 5" />
            <path d="M5 3h14" />
          </svg>
          <span className="mp-drop__title">
            Drop a price file here or <span className="mp-drop__link">choose a file</span>
          </span>
          <span className="mp-drop__hint">
            {fileName ? `Chosen: ${fileName}` : 'CSV · Metal Quote Table layout'}
          </span>
          <input
            ref={input}
            type="file"
            name="file"
            className="visually-hidden"
            accept=".csv,.txt,text/csv,text/plain"
            aria-label="Price file"
            aria-invalid={errors.file ? true : undefined}
            onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)}
          />
        </label>
        <div className="mp-upload">
          <div className="mp-field">
            <label htmlFor="price-scope">Apply to</label>
            <select id="price-scope" name="scope" defaultValue="reference">
              <option value="reference">This reference only ({referenceLabel})</option>
              <option value="all">Every reference in the file</option>
            </select>
          </div>
          <button
            type="submit"
            className="mp-btn mp-btn--primary"
            disabled={saving || fileName === null}
          >
            {saving ? 'Uploading…' : 'Upload'}
          </button>
        </div>
        {errors.file ? (
          <p className="field__error" role="alert">
            {errors.file}
          </p>
        ) : null}
      </Form>
      {report ? <UploadReportView report={report} /> : null}
    </section>
  );
}

export function UploadReportView({ report }: { report: UploadReport }) {
  return (
    <div className="upload-report" role="status">
      <p>
        <strong>{report.fileName}</strong>: {report.added} {report.added === 1 ? 'price' : 'prices'}{' '}
        added
        {report.addedByReference.length > 0
          ? ` (${report.addedByReference.map((r) => `${r.name}: ${r.count}`).join(', ')})`
          : ''}
        , {report.kept} kept as they are, {report.conflicts.length}{' '}
        {report.conflicts.length === 1 ? 'conflict' : 'conflicts'}, {report.skipped.length} skipped.
      </p>
      {report.conflicts.length > 0 ? (
        <>
          <p>
            These dates already have a different price. The price they have stays; the one in the
            file was not applied, so a price that was changed by hand stays marked Adjusted or
            Manual:
          </p>
          <table className="upload-report__skipped">
            <thead>
              <tr>
                <th scope="col">Line</th>
                <th scope="col">Date</th>
                <th scope="col">Reference</th>
                <th scope="col">Kept</th>
                <th scope="col">In the file</th>
              </tr>
            </thead>
            <tbody>
              {report.conflicts.map((c) => (
                <tr key={`${c.line}-${c.reference}`}>
                  <td>{c.line}</td>
                  <td>{c.date}</td>
                  <td>{c.reference}</td>
                  <td>
                    {c.existing} ({c.existingAdjusted ? 'Adjusted' : c.existingSource})
                  </td>
                  <td>{c.incoming}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
      {report.ignoredColumns.length > 0 ? (
        <>
          <p>Columns left out:</p>
          <ul>
            {report.ignoredColumns.map((c) => (
              <li key={c.header}>
                {c.header}: {c.reason}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {report.skipped.length > 0 ? (
        <>
          <p>Skipped:</p>
          <table className="upload-report__skipped">
            <thead>
              <tr>
                <th scope="col">Line</th>
                <th scope="col">Date</th>
                <th scope="col">Reference</th>
                <th scope="col">Reason</th>
              </tr>
            </thead>
            <tbody>
              {report.skipped.map((s, i) => (
                <tr key={`${s.line}-${s.reference}-${i}`}>
                  <td>{s.line}</td>
                  <td>{s.date}</td>
                  <td>{s.reference}</td>
                  <td>{s.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </div>
  );
}
