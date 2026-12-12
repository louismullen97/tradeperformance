import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';

/** How much of circle n (1–5) a rating fills: whole, half or none. */
export const circleFill = (value: number | null, n: number) => (value === null ? 0 : value >= n ? 100 : value >= n - 0.5 ? 50 : 0);

/**
 * A 1–5 rating as five circles that fill dark, in halves: the left half of a circle gives .5.
 * Pressing the current value clears it. Arrow keys step by half a point.
 */
export function RatingCircles({ value, onChange, label }: { value: number | null; onChange: (v: number | null) => void; label: string }) {
  const pick = (e: MouseEvent<HTMLButtonElement>, n: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    const v = e.clientX - r.left < r.width / 2 ? n - 0.5 : n;
    onChange(v === value ? null : v);
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowRight: 0.5, ArrowUp: 0.5, ArrowLeft: -0.5, ArrowDown: -0.5 }[e.key];
    if (!step) return;
    e.preventDefault();
    const v = Math.min(5, Math.max(0, (value ?? 0) + step));
    onChange(v === 0 ? null : v);
  };
  return (
    <span className="rating" role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={5} aria-valuenow={value ?? 0} aria-valuetext={value === null ? 'Not rated' : `${value} out of 5`} onKeyDown={key}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" tabIndex={-1} aria-hidden="true" className="rating__dot" style={{ '--fill': `${circleFill(value, n)}%` } as CSSProperties} onClick={(e) => pick(e, n)} />
      ))}
      <span className="rating__n">{value ?? '—'}</span>
    </span>
  );
}
