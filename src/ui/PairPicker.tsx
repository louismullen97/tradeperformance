import { useState, type FocusEvent } from 'react';
import { formatPair, uniquePairs } from '../domain/trades/pair';

const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** "gbpjpy" or "GBP/JPY" becomes "GBP JPY" once it matches a known pair; anything else is kept as typed. */
export const matchPair = (typed: string, options: string[]) => (options.some((o) => squash(o) === squash(typed) && squash(typed)) ? formatPair(typed) : typed);
/** Pairs to offer for what's typed: containing it, the ones starting with it first. */
export const pairOptions = (typed: string, options: string[], max = 12) => {
  const q = squash(typed);
  return options
    .filter((o) => squash(o).includes(q))
    .sort((a, b) => +!squash(a).startsWith(q) - +!squash(b).startsWith(q))
    .slice(0, max);
};

/**
 * A pair, typed or tapped: a search box with the journal's pairs as buttons under it, as in the
 * Journal's filter. The buttons show while you're choosing and fold away once a pair is set.
 */
export function PairPicker({ value, options, onChange, label = 'Pair', placeholder = 'Search pairs…', disabled }: { value: string; options: string[]; onChange: (pair: string) => void; label?: string; placeholder?: string; disabled?: boolean }) {
  const [choosing, setChoosing] = useState(false);
  options = uniquePairs(options);
  const shown = pairOptions(value, options);
  const leave = (e: FocusEvent<HTMLDivElement>) => !e.currentTarget.contains(e.relatedTarget) && setChoosing(false);
  return (
    <div className="pair-picker" onFocus={() => setChoosing(true)} onBlur={leave}>
      <input
        className="input pair-picker__search"
        type="search"
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="characters"
        value={value}
        disabled={disabled}
        onChange={(e) => (onChange(matchPair(e.target.value, options)), setChoosing(true))}
      />
      {(choosing || !value) && shown.length > 0 && (
        <div className="pair-picker__options" role="group" aria-label={`${label} options`}>
          {shown.map((o) => (
            <button
              key={o}
              type="button"
              aria-pressed={o === value}
              className={`tag-toggle tag-toggle--neutral ${o === value ? 'is-active' : ''}`}
              disabled={disabled}
              // Keep focus in the box (Safari doesn't focus buttons, so the list would vanish mid-click).
              onPointerDown={(e) => e.preventDefault()}
              // Typing already picks the matching pill, so a tap always chooses it; clear the box to unset.
              onClick={() => {
                onChange(o);
                setChoosing(false);
              }}
            >
              {o}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
