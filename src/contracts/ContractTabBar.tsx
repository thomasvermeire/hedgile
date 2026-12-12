import { Lock as LockIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { SegmentedControl } from '../ui/SegmentedControl';
import type { RecordTab } from '../ui/RecordPage';
import { overviewTabs } from './overview';
import {
  browserStorage,
  pinnedInOrder,
  readPins,
  sections,
  termSections,
  togglePin,
  writePins,
  type SectionId,
} from './section-pins';

const OVERVIEW_LABEL = overviewTabs[0].label;

/** Pushpin of the design: outlined when free, filled when pinned. */
function PinIcon({ filled }: { filled: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
}

/**
 * The contract page's tab bar in two groups: the contract terms as a segmented control (on a saved
 * contract followed by Pricing lines and Hedging lines), then the record activity as underlined tabs (Overview and the pinned sections) with a "More" menu for the
 * other sections, each with a pin toggle. The bar wraps on a narrow screen. On a contract that is
 * not saved yet the activity group is replaced by a note.
 */
export function ContractTabBar({
  formTabs,
  current,
  onSelect,
  saved,
}: {
  formTabs: RecordTab[];
  current: string;
  onSelect: (id: string) => void;
  saved: boolean;
}) {
  const [pins, setPins] = useState<SectionId[]>(() => readPins(browserStorage()));
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const away = (event: MouseEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', escape);
    };
  }, [moreOpen]);

  const pinned = pinnedInOrder(pins);
  const inMore = sections.find((s) => s.id === current && !pins.includes(s.id));
  // A saved contract shows its Pricing lines and Hedging lines in the terms group, after the form tabs.
  const termTabs = [...formTabs, ...(saved ? termSections : [])];
  const isForm = termTabs.some((t) => t.id === current);
  const activityTabs = [
    { id: 'overview', label: OVERVIEW_LABEL },
    ...sections.filter((s) => pinned.includes(s.id)),
  ];

  function pick(id: string) {
    setMoreOpen(false);
    onSelect(id);
  }
  function pin(id: SectionId) {
    const next = togglePin(pins, id);
    setPins(next);
    writePins(browserStorage(), next);
  }

  return (
    <div className="contract-tabbar">
      <SegmentedControl
        label="Contract terms"
        segments={termTabs.map((t) => ({
          id: t.id,
          label: t.label,
          ...('hasError' in t && t.hasError ? { hasError: true } : {}),
        }))}
        active={isForm ? current : ''}
        onChange={onSelect}
      />
      <span className="contract-tabbar__divider" aria-hidden="true" />
      {saved ? (
        <div role="tablist" aria-label="Contract activity" className="contract-tabbar__activity">
          {activityTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              className="contract-tab"
              aria-selected={tab.id === current}
              onClick={() => pick(tab.id)}
            >
              {tab.label}
            </button>
          ))}
          <span className="contract-tabbar__more" ref={moreRef}>
            <button
              type="button"
              className="contract-tab"
              aria-haspopup="true"
              aria-expanded={moreOpen}
              data-current={inMore ? 'true' : undefined}
              onClick={() => setMoreOpen((open) => !open)}
            >
              {inMore ? inMore.label : 'More'}
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
            {moreOpen && (
              <div role="group" aria-label="More sections" className="contract-more">
                <p className="contract-more__hint">Pin a section to keep it in the bar</p>
                {sections.map((s) => {
                  const on = pins.includes(s.id);
                  return (
                    <div key={s.id} className="contract-more__row">
                      <button
                        type="button"
                        className="contract-more__item"
                        aria-current={s.id === current ? 'true' : undefined}
                        onClick={() => pick(s.id)}
                      >
                        {s.label}
                      </button>
                      <button
                        type="button"
                        className="contract-more__pin"
                        aria-label={`${on ? 'Unpin' : 'Pin'} ${s.label}`}
                        aria-pressed={on}
                        onClick={() => pin(s.id)}
                      >
                        <PinIcon filled={on} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </span>
        </div>
      ) : (
        <p className="contract-tabbar__note">
          <LockIcon aria-hidden="true" size={14} />
          {overviewTabs.length} more after saving
        </p>
      )}
    </div>
  );
}
