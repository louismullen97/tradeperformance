import { useState } from 'react';
import { Icon } from './primitives';

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Click tags to toggle them, type to add one. A typed tag that matches an
 * existing one apart from case or spacing reuses it, so the library doesn't
 * fill up with near-duplicates.
 */
export function TagPicker({
  label,
  tone,
  options,
  value,
  onChange,
  toneOf,
}: {
  label: string;
  tone: 'gain' | 'loss' | 'neutral';
  options: string[];
  value: string[];
  onChange: (v: string[]) => void;
  /** Per-tag tone, e.g. good and bad behaviours in one picker. */
  toneOf?: (tag: string) => 'gain' | 'loss' | 'neutral';
}) {
  const [draft, setDraft] = useState('');
  const all = [...new Set([...options, ...value])];
  const toggle = (t: string) => onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t]);
  return (
    <div className="daily-field">
      <span className="label">{label}</span>
      <div className="tag-picker">
        {all.map((t) => (
          <button key={t} className={`tag-toggle tag-toggle--${toneOf?.(t) ?? tone} ${value.includes(t) ? 'is-active' : ''}`} aria-pressed={value.includes(t)} onClick={() => toggle(t)}>
            {value.includes(t) && <Icon name="check" size={11} />}
            {t}
          </button>
        ))}
        <form
          className="tag-picker__add"
          onSubmit={(e) => {
            e.preventDefault();
            const typed = draft.trim().replace(/,/g, ' ');
            const t = all.find((x) => norm(x) === norm(typed)) ?? typed;
            if (t && !value.includes(t)) onChange([...value, t]);
            setDraft('');
          }}
        >
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="+ Add tag" aria-label={`Add a ${label.toLowerCase()} tag`} />
        </form>
      </div>
    </div>
  );
}
