import { Form } from 'react-router';
import type { UploadReport } from './types';

interface Props {
  referenceId: string;
  referenceName: string;
  saving?: boolean;
  /** The outcome of the last upload on this page. */
  report?: UploadReport | null;
  errors?: Partial<Record<string, string>>;
}

/** Download and upload of prices: this reference or every reference, in one file. */
export function PriceFilePanel({
  referenceId,
  referenceName,
  saving = false,
  report = null,
  errors = {},
}: Props) {
  const query = (id: string | null) =>
    `/api/market-data/prices/download${id ? `?referenceId=${encodeURIComponent(id)}` : ''}`;
  return (
    <section className="price-files" aria-label="Download and upload prices">
      <h2>Download and upload</h2>
      <p>
        <a className="button button--small" href={query(referenceId)} download>
          Download {referenceName}
        </a>{' '}
        <a className="button button--small" href={query(null)} download>
          Download all references
        </a>
      </p>
      <Form method="post" encType="multipart/form-data" className="price-files__upload">
        <input type="hidden" name="intent" value="upload" />
        <div className="field">
          <label htmlFor="price-file">Price file (CSV in the Metal Quote Table layout)</label>
          <input
            id="price-file"
            type="file"
            name="file"
            accept=".csv,.txt,text/csv,text/plain"
            required
            aria-invalid={errors.file ? true : undefined}
          />
        </div>
        <div className="field">
          <label htmlFor="price-scope">Apply to</label>
          <select id="price-scope" name="scope" defaultValue="reference">
            <option value="reference">{referenceName} only</option>
            <option value="all">Every reference in the file</option>
          </select>
        </div>
        <button type="submit" className="button button--primary button--small" disabled={saving}>
          {saving ? 'Uploading…' : 'Upload'}
        </button>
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
            file was not applied:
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
                    {c.existing} ({c.existingSource})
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
