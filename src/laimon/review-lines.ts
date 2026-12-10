/**
 * How the read-only lines of the review screen word what is in the form (browser-safe, pure). Empty
 * text means "not set": the screen shows it grey and opens the line for editing.
 */

export interface QuantityValues {
  quantity?: string;
  unit?: string;
  quantityBasis?: string;
  quantityBasisElement?: string;
}

/** "355 mt contained Ni", "355 mt wet product", "355 mt"; empty without a quantity. */
export function quantityText(v: QuantityValues): string {
  const quantity = (v.quantity ?? '').trim();
  if (!quantity) return '';
  const head = [quantity, (v.unit ?? '').trim()].filter(Boolean).join(' ');
  const element = (v.quantityBasisElement ?? '').trim();
  switch (v.quantityBasis) {
    case 'contained_metal':
      return `${head} contained ${element || 'metal'}`;
    case 'wet_product':
      return `${head} wet product`;
    case 'dry_product':
      return `${head} dry product`;
    default:
      return head;
  }
}

/** "± 20% · seller's option", "± 20%"; empty without a tolerance. */
export function toleranceText(v: { tolerancePct?: string; toleranceOption?: string }): string {
  const pct = (v.tolerancePct ?? '').trim();
  if (!pct) return '';
  const holder = (v.toleranceOption ?? '').trim();
  return holder ? `± ${pct}% · ${holder}'s option` : `± ${pct}%`;
}

/** A limit of the contractual analysis: the number, or an em dash when there is none. */
export function limitText(limit: string | undefined): string {
  const value = (limit ?? '').trim();
  return value === '' ? '—' : value;
}

/** True when every value is blank. */
export function allEmpty(values: Record<string, string | undefined>): boolean {
  return Object.values(values).every((v) => (v ?? '').trim() === '');
}
