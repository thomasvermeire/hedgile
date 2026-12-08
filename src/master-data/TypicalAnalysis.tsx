import { TYPICAL_ANALYSIS_STAGE, type AnalysisLine } from './materials';

/** A material's typical analysis, shown as quality stage TA: "TA · H2O 46% NWW · Ni 40% NDW". */
export function TypicalAnalysis({ lines }: { lines: AnalysisLine[] }) {
  if (lines.length === 0) return null;
  return (
    <p className="typical-analysis">
      <strong>{TYPICAL_ANALYSIS_STAGE}</strong>{' '}
      {lines.map((l) => `${l.element} ${l.percentage}% ${l.basis}`).join(' · ')}
    </p>
  );
}
