import { elements } from './elements';

interface PeriodicTableProps {
  /** Symbols of the metals that are active today: solid blue and not selectable again. */
  activeSymbols: readonly string[];
  /** Symbols selected in the picker (shown light blue, aria-pressed). */
  selected?: readonly string[];
  /** Clicking a metal that can be activated toggles it; nothing is saved by a click. */
  onToggle?: (symbol: string) => void;
  /** Disables every button, e.g. while the choice is being confirmed or saved. */
  disabled?: boolean;
}

/**
 * The Mendeleev table with the lanthanides and actinides below it. Every element is a button of
 * type "button": a click only calls `onToggle` for a metal that can be activated. Non-metals and
 * metals that are already active cannot be clicked.
 */
export function PeriodicTable({
  activeSymbols,
  selected = [],
  onToggle,
  disabled = false,
}: PeriodicTableProps) {
  const active = new Set(activeSymbols);
  const chosen = new Set(selected);
  return (
    <div className="periodic-table" role="group" aria-label="Periodic table of the elements">
      {elements.map((e) => {
        const isActive = active.has(e.symbol);
        const isSelected = chosen.has(e.symbol);
        const state = !e.isMetal
          ? 'not a metal'
          : isActive
            ? 'active'
            : isSelected
              ? 'selected'
              : 'activate';
        const className = [
          'element',
          e.isMetal ? 'element--metal' : 'element--nonmetal',
          isActive ? 'is-active' : '',
          isSelected ? 'is-selected' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const selectable = e.isMetal && !isActive;
        return (
          <button
            key={e.symbol}
            type="button"
            className={className}
            style={{ gridColumn: e.column, gridRow: e.row }}
            disabled={disabled || !selectable}
            aria-pressed={selectable ? isSelected : undefined}
            aria-label={`${e.name} (${e.symbol}), ${state}`}
            title={`${e.name}, ${state}`}
            onClick={() => onToggle?.(e.symbol)}
          >
            <span className="element__number">{e.number}</span>
            <span className="element__symbol">{e.symbol}</span>
          </button>
        );
      })}
      <span className="element-marker" style={{ gridColumn: 3, gridRow: 6 }} aria-hidden="true">
        57–71
      </span>
      <span className="element-marker" style={{ gridColumn: 3, gridRow: 7 }} aria-hidden="true">
        89–103
      </span>
    </div>
  );
}
