import { z } from 'zod';

/** `limit` and `cursor` of every list tool. */
export const pageFields = {
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe('How many records to return (1-100, default 25).'),
  cursor: z
    .string()
    .optional()
    .describe('The nextCursor of the previous page; leave out for the first page.'),
};

export const DEFAULT_LIMIT = 25;

export interface Page<T> {
  items: T[];
  /** Pass as `cursor` to get the next page; null on the last page. */
  nextCursor: string | null;
  total: number;
}

/** A page of an in-memory list. The cursor is `o<offset>`; one that is not ours starts again at the first page. */
export function paginate<T>(
  all: readonly T[],
  paging: { limit?: number | undefined; cursor?: string | undefined }
): Page<T> {
  const limit = paging.limit ?? DEFAULT_LIMIT;
  const parsed = paging.cursor ? Number.parseInt(paging.cursor.replace(/^o/, ''), 10) : 0;
  const offset = Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
  const items = all.slice(offset, offset + limit);
  const next = offset + limit;
  return { items, nextCursor: next < all.length ? `o${next}` : null, total: all.length };
}
