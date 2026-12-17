import { useEffect, useRef, useState } from 'react';
import { TagPicker } from './TagPicker';

/** Tags folded into one chip ("Calm, Hesitant"); click it to pick from a small panel. */
export function TagChip({ label, empty, options, value, onChange, disabled }: {
  /** Heading in the panel, e.g. "Feeling". */
  label: string;
  /** Chip text when nothing is picked, e.g. "+ Feeling". */
  empty: string;
  options: string[];
  value: string[];
  onChange: (v: string[]) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  // Close on a click outside it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  return (
    <span className="tag-chip" ref={ref}>
      {/* Each pick is its own pill, so long setup names stay readable. */}
      {value.map((v) => (
        <button key={v} type="button" className="tag-toggle tag-toggle--neutral is-active" onClick={() => setOpen((o) => !o)} disabled={disabled}>
          {v}
        </button>
      ))}
      <button type="button" className="tag-toggle tag-toggle--neutral" aria-expanded={open} aria-label={value.length ? `Change ${label.toLowerCase()}` : undefined} onClick={() => setOpen((o) => !o)} disabled={disabled}>
        {value.length ? '+' : empty}
      </button>
      {open && (
        <div className="tag-chip__pop" role="dialog" aria-label={label}>
          <TagPicker label={label} tone="neutral" options={options} value={value} onChange={onChange} />
        </div>
      )}
    </span>
  );
}
