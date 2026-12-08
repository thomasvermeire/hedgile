/** The per-lot assays of a certificate of analysis, as Laimon reads them (one lot per line). */

export interface CoaLot {
  /** The lot as printed ("01" for "Lot 01"); matched to the delivery's lot by its position. */
  lotNo: number;
  elements: { element: string; percentage: string }[];
}

const ELEMENT = /^([A-Z][a-z]?)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*%?$/;

/**
 * "Lot 01: Ni 38.26%; Co 2.39%; Fe 0.40%" -> lot 1 with its elements. Lines that cannot be read are
 * returned too, so the user sees what was left out.
 */
export function parseCoaLots(text: string | null | undefined): {
  lots: CoaLot[];
  unreadable: string[];
} {
  const lots: CoaLot[] = [];
  const unreadable: string[] = [];
  for (const raw of (text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const head = /^lot\s*(?:no\.?\s*)?0*(\d+)\s*[:\-–]\s*(.+)$/i.exec(line);
    if (!head) {
      unreadable.push(line);
      continue;
    }
    const elements: CoaLot['elements'] = [];
    let ok = true;
    for (const part of head[2]!.split(';')) {
      const piece = part.trim();
      if (!piece) continue;
      const m = ELEMENT.exec(piece);
      if (!m) {
        ok = false;
        break;
      }
      elements.push({ element: m[1]!, percentage: m[2]!.replace(',', '.') });
    }
    if (!ok || elements.length === 0) unreadable.push(line);
    else lots.push({ lotNo: Number(head[1]), elements });
  }
  return { lots, unreadable };
}
