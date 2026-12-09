import { Lock } from './Lock';

export type Segment = {
  id: string;
  label: string;
  locked?: boolean;
  hasError?: boolean;
};

/**
 * The record pages' segmented control: a grey pill with one white "chip" for
 * the chosen segment (design: contract record page, master data pages).
 * Each segment is a 44 px high `role="tab"` button.
 */
export function SegmentedControl({
  label,
  segments,
  active,
  onChange,
}: {
  label: string;
  segments: readonly Segment[];
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <div role="tablist" aria-label={label} className="segmented">
      {segments.map((segment) => {
        const selected = segment.id === active;
        return (
          <button
            key={segment.id}
            type="button"
            role="tab"
            className="segmented__item"
            aria-selected={selected}
            disabled={segment.locked}
            onClick={() => onChange(segment.id)}
          >
            {segment.label}
            {segment.locked && <Lock />}
            {segment.hasError && (
              <span className="record-page__error-dot" role="img" aria-label="has errors" />
            )}
          </button>
        );
      })}
    </div>
  );
}
