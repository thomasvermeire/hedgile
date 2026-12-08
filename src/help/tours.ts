/**
 * Which guided tours a person has done. Kept in the browser (localStorage), per browser: it is
 * a convenience tick, not organisation data. A broken or missing storage just means "none done".
 */
export const TOURS_DONE_KEY = 'hedgile.tours.done';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function browserStore(): Store | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** The ids of the tours done; anything unreadable counts as none. */
export function toursDone(store: Store | null = browserStore()): string[] {
  if (!store) return [];
  try {
    const parsed: unknown = JSON.parse(store.getItem(TOURS_DONE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** Remember a tour as done (idempotent); returns the new list. */
export function markTourDone(id: string, store: Store | null = browserStore()): string[] {
  const done = toursDone(store);
  if (done.includes(id)) return done;
  const next = [...done, id];
  try {
    store?.setItem(TOURS_DONE_KEY, JSON.stringify(next));
  } catch {
    // storage full or blocked: the tick is lost, the tour still worked
  }
  return next;
}
