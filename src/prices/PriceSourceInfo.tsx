import { sourceTypeLabels } from '../markets/markets';
import { formatDate } from '../ui/format';
import type { PriceSource } from './types';

/** "09 Dec 2026, 13:08" in the user's time zone; anything that is not a time comes back unchanged. */
function when(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${formatDate(day)}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Top right of a metal reference page: how the prices arrived (Manual, Upload, Connection) and when
 * the latest one was written. For an upload the file name links to the uploaded file.
 */
export function PriceSourceInfo({ source }: { source: PriceSource | null }) {
  if (!source) {
    return (
      <p className="mp-source" aria-label="Source and last update">
        Last update none yet
      </p>
    );
  }
  return (
    <p className="mp-source" aria-label="Source and last update">
      <span>
        Source: {sourceTypeLabels[source.type]}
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
      </span>
      <br />
      <span>
        Last update <time dateTime={source.updatedAt}>{when(source.updatedAt)}</time>
      </span>
    </p>
  );
}
