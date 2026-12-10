/**
 * Reading versions of a draft (browser-safe, pure). Every reading of a document is a version; a new
 * reading is merged into the draft by one rule: a value the person typed by hand (`edited`) is never
 * overwritten unless they accept the new one, every other changed value takes the new reading at once and
 * is still listed, with its old value, so the person sees what moved.
 */
import type { DraftFields, ExtractedField } from './kinds';

export type ReadingSource = 'claude' | 'laimon' | 'person';

/** One reading of the draft: when, by whom and from which source (model is null for Claude). */
export interface ReadingInfo {
  version: number;
  source: ReadingSource;
  userId: string | null;
  readBy: string | null;
  model: string | null;
  createdAt: string;
  /** The reading rules that were active when this version was read (text as it was then). */
  rules: { id: string; instruction: string; partnerId: string | null }[];
}

/** A field whose value differs between the draft before a reading and that reading. */
export interface ReadingChange {
  field: string;
  oldValue: string | null;
  newValue: string | null;
  /** The old value was typed by hand: the draft keeps it until the person accepts the new one. */
  handEdited: boolean;
  /** The new value is in the draft (taken at once, or accepted). */
  applied: boolean;
}

export interface Comparison {
  version: number;
  changes: ReadingChange[];
}

const valueOf = (field: ExtractedField | undefined): string | null => field?.value ?? null;

/** The fields whose value differs between the draft before the reading and the reading, with their state. */
export function compareReadings(
  previous: DraftFields,
  read: DraftFields,
  applied: readonly string[]
): ReadingChange[] {
  const changes: ReadingChange[] = [];
  for (const [field, next] of Object.entries(read)) {
    const old = previous[field];
    if (valueOf(old) === valueOf(next)) continue;
    changes.push({
      field,
      oldValue: valueOf(old),
      newValue: valueOf(next),
      handEdited: old?.edited === true,
      applied: applied.includes(field),
    });
  }
  return changes;
}

/**
 * What the draft holds after a new reading: the new value of every field that is not hand-edited, the
 * hand-edited ones as they were. `applied` names the changed fields that took the new value.
 */
export function mergeReading(
  previous: DraftFields,
  read: DraftFields
): { fields: DraftFields; applied: string[] } {
  const fields: DraftFields = {};
  const applied: string[] = [];
  for (const [name, next] of Object.entries(read)) {
    const old = previous[name];
    if (old?.edited === true) {
      fields[name] = old;
      continue;
    }
    fields[name] = next;
    if (valueOf(old) !== valueOf(next)) applied.push(name);
  }
  return { fields, applied };
}
