/** Incoterms and country of origin of a contract (browser-safe). Migration 0030. */

export const incotermRules = [
  'EXW',
  'FCA',
  'FAS',
  'FOB',
  'CFR',
  'CIF',
  'CPT',
  'CIP',
  'DAP',
  'DPU',
  'DDP',
] as const;
export type IncotermRule = (typeof incotermRules)[number];

export const incotermVersions = ['2020', '2010'] as const;
export type IncotermVersion = (typeof incotermVersions)[number];
export const DEFAULT_INCOTERM_VERSION: IncotermVersion = '2020';

/** The rule in a printed text ("fob" -> FOB), or null when it is none of the 11 rules. */
export function incotermRuleOf(text: string | null | undefined): IncotermRule | null {
  const t = (text ?? '').trim().toUpperCase();
  return (incotermRules as readonly string[]).includes(t) ? (t as IncotermRule) : null;
}

/** "FOB Port of Prony Bay, New Caledonia (Incoterms 2020)"; empty when no rule is set. */
export function incotermText(c: {
  incoterm?: string | null;
  incotermPlace?: string | null;
  incotermVersion?: string | null;
}): string {
  if (!c.incoterm) return '';
  const base = [c.incoterm, (c.incotermPlace ?? '').trim()].filter(Boolean).join(' ');
  return c.incotermVersion ? `${base} (Incoterms ${c.incotermVersion})` : base;
}
