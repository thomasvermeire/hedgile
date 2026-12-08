import { sourceTypeLabels } from '../markets/markets';
import type { PriceSource } from './types';

function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : `${date.toISOString().replace('T', ' ').slice(0, 16)} UTC`;
}

/**
 * Top right of a metal reference page: how the prices arrived (Manual, Upload, Connection) and when
 * the latest one was written. For an upload the file name links to the uploaded file.
 */
export function PriceSourceInfo({ source }: { source: PriceSource | null }) {
  if (!source) {
    return (
      <dl className="price-source" aria-label="Source and last update">
        <div>
          <dt>Last update</dt>
          <dd>none yet</dd>
        </div>
      </dl>
    );
  }
  return (
    <dl className="price-source" aria-label="Source and last update">
      <div>
        <dt>Source</dt>
        <dd>
          {sourceTypeLabels[source.type]}
          {source.type === 'upload' && source.fileName ? (
            <>
              {' · '}
              {source.attachmentId ? (
                <a href={`/attachments/${encodeURIComponent(source.attachmentId)}`}>
                  {source.fileName}
                </a>
              ) : (
                source.fileName
              )}
            </>
          ) : null}
        </dd>
      </div>
      <div>
        <dt>Last update</dt>
        <dd>
          <time dateTime={source.updatedAt}>{when(source.updatedAt)}</time>
        </dd>
      </div>
    </dl>
  );
}
