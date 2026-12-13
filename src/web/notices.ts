/**
 * The notices the API handed back (header `X-Hedgile-Notices`, see src/notices): kept in the page until the
 * person dismisses them, so they stay visible across the navigation that follows a save.
 */
import { useSyncExternalStore } from 'react';
import type { Notice } from '../notices/notices';

export interface ShownNotice extends Notice {
  id: number;
}

let shown: ShownNotice[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};

/** Adds notices (the same title and cause shown once). */
export function publishNotices(notices: readonly Notice[]): void {
  const fresh = notices.filter(
    (n) => !shown.some((s) => s.title === n.title && s.cause === n.cause)
  );
  if (fresh.length === 0) return;
  shown = [...shown, ...fresh.map((n) => ({ ...n, id: nextId++ }))];
  emit();
}

export function dismissNotice(id: number): void {
  shown = shown.filter((n) => n.id !== id);
  emit();
}

export function dismissAllNotices(): void {
  shown = [];
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useNotices(): ShownNotice[] {
  return useSyncExternalStore(
    subscribe,
    () => shown,
    () => shown
  );
}
