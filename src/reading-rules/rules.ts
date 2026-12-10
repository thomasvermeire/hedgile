/**
 * Reading rules (browser-safe, pure): short plain-language instructions about how a kind of document is
 * read, taught by the team ("our contract number is the buyer's reference"). Hedgile stores and serves
 * them; Claude or Laimon follow them when they read. A rule never holds a value: the optional example is an
 * illustration only, values always come from the document being read.
 */
import { z } from 'zod';
import { extractionKinds } from '../laimon/kinds.js';

export interface ReadingRule {
  id: string;
  kind: string;
  /** The vendor (business partner id) the rule is narrowed to; null = every vendor. */
  partnerId: string | null;
  partnerName: string | null;
  instruction: string;
  /** A worked example, an illustration only. */
  example: string | null;
  active: boolean;
  /** Who taught it. */
  authorId: string | null;
  author: string | null;
  /** The draft (source document) it was taught from, if any. */
  sourceDraftId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What a reading version keeps of a rule: the text as it was when the document was read. */
export interface RuleSnapshot {
  id: string;
  instruction: string;
  partnerId: string | null;
}

/** The document kinds a rule can be about: every extraction kind but the company one. */
export const ruleKinds: { id: string; label: string }[] = Object.values(extractionKinds)
  .filter((k) => k.id !== 'company')
  .map((k) => ({ id: k.id, label: k.label }));

export const ruleKindIds = ruleKinds.map((k) => k.id);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const instruction = z
  .string()
  .trim()
  .min(3, 'Write the rule in a few words')
  .max(500, 'Keep the rule under 500 characters');

export const readingRuleInput = z.object({
  kind: z
    .string()
    .trim()
    .refine((k) => ruleKindIds.includes(k), 'Choose a document kind'),
  instruction,
  example: optionalText(1000),
  partnerId: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v : null)),
  /** The draft the rule was taught from (members may add rules this way). */
  sourceDraftId: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v : null)),
});
export type ReadingRuleInput = z.output<typeof readingRuleInput>;

export const readingRulePatch = z.object({
  instruction: instruction.optional(),
  example: z
    .string()
    .trim()
    .max(1000)
    .nullable()
    .transform((v) => (v ? v : null))
    .optional(),
  partnerId: z
    .string()
    .trim()
    .nullable()
    .transform((v) => (v ? v : null))
    .optional(),
  active: z.boolean().optional(),
});
export type ReadingRulePatch = z.output<typeof readingRulePatch>;

export const snapshotOf = (rules: readonly ReadingRule[]): RuleSnapshot[] =>
  rules.map(({ id, instruction: text, partnerId }) => ({ id, instruction: text, partnerId }));

/**
 * The rules as text for a prompt: each with its id, so a model can say which rule shaped a value
 * (`ruleId` on the field). Empty when there are none.
 */
export function rulesPrompt(rules: readonly ReadingRule[]): string {
  if (rules.length === 0) return '';
  const lines = rules.map((r) => {
    const scope = r.partnerName ? ` (only for ${r.partnerName})` : '';
    const example = r.example ? `\n  Example, an illustration only: ${r.example}` : '';
    return `- ${r.id}${scope}: ${r.instruction}${example}`;
  });
  return `This team has taught these reading rules. Follow them over your own habits. An example only illustrates a rule: every value still comes from this document, never from an example. When a rule shaped a value, give that rule's id as ruleId of the field.\n${lines.join('\n')}`;
}

/** "Delivery date: " + the person's words, for a rule about one field. */
export function ruleForField(fieldLabel: string, text: string): string {
  const words = text.trim();
  return words ? `${fieldLabel}: ${words}` : '';
}

/** A value the person changed by hand against the reading, with the rule Hedgile proposes for it. */
export interface RuleOffer {
  field: string;
  label: string;
  /** What the reading gave. */
  from: string | null;
  /** What the person changed it to. */
  to: string | null;
  /** The proposed rule text; the person edits it before saving. */
  proposal: string;
}

// --- turning a hand edit into a proposed rule ---------------------------------------------------------

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

/** [year, month 1-12] of a text that names only a month ("December 2018", "2018-12", "12/2018"), else null. */
function monthOnly(text: string): [number, number] | null {
  const t = text.trim().toLowerCase();
  const named = /^([a-z]+)\.?,?\s+(\d{4})$/.exec(t);
  if (named) {
    const index = MONTHS.findIndex((m) => m === named[1] || m.slice(0, 3) === named[1]);
    if (index >= 0) return [Number(named[2]), index + 1];
  }
  const iso = /^(\d{4})-(\d{2})$/.exec(t);
  if (iso && Number(iso[2]) >= 1 && Number(iso[2]) <= 12) return [Number(iso[1]), Number(iso[2])];
  const slash = /^(\d{1,2})\/(\d{4})$/.exec(t);
  if (slash && Number(slash[1]) >= 1 && Number(slash[1]) <= 12) {
    return [Number(slash[2]), Number(slash[1])];
  }
  return null;
}

/** [year, month, day] of a full date (ISO, dd/mm/yyyy or dd.mm.yyyy), else null. */
function fullDate(text: string): [number, number, number] | null {
  const t = text.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (iso) return [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  const dmy = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(t);
  if (dmy) return [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])];
  return null;
}

const ordinal = (n: number): string => {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const suffix = ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
};

/**
 * The rule Hedgile proposes when the person changed a value from what the document reading gave. A plain
 * rule-based wording from the field name and the two values, never a calculation of a figure: a month only
 * turned into a date of that month becomes "a month only → the 15th (or the last day) of that month";
 * anything else is worded as "read A as B". The person edits the text before anything is saved.
 */
export function proposeRuleFromEdit(
  fieldLabel: string,
  from: string | null,
  to: string | null
): string {
  const label = fieldLabel.replace(/\s*\(.*\)\s*$/, '').trim() || fieldLabel;
  if (to === null || to.trim() === '') {
    return `${label}: leave empty when the document says "${(from ?? '').trim()}"`;
  }
  if (from === null || from.trim() === '') {
    return `${label}: when the reading finds nothing, use "${to.trim()}"`;
  }
  const month = monthOnly(from);
  const date = fullDate(to);
  if (month && date && date[0] === month[0] && date[1] === month[1]) {
    const lastDay = new Date(Date.UTC(month[0], month[1], 0)).getUTCDate();
    const day = date[2] === lastDay ? 'the last day' : `the ${ordinal(date[2])}`;
    return `${label}: a month only → ${day} of that month`;
  }
  return `${label}: read "${from.trim()}" as "${to.trim()}"`;
}
