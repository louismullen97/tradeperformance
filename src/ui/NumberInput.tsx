import { useState } from 'react';

/**
 * A number field that takes a minus sign and half-typed values ("-", "0.") as you type.
 * A browser number box reads those as empty, so a loss couldn't be entered.
 */
export function NumberInput({ value, onChange, className, ...rest }: { value: number | null | undefined; onChange: (n: number | null) => void; className?: string; autoFocus?: boolean; disabled?: boolean; 'aria-label'?: string }) {
  const [text, setText] = useState(value === null || value === undefined ? '' : String(value));
  // Changed from outside (a reset, another field): show the new value.
  const shown = parse(text) === (value ?? null) ? text : value === null || value === undefined ? '' : String(value);
  return (
    <input
      {...rest}
      className={className}
      type="text"
      inputMode="text"
      value={shown}
      onChange={(e) => {
        const raw = e.target.value.replace(',', '.').replace(/[−–]/g, '-');
        if (!/^-?\d*\.?\d*$/.test(raw)) return;
        setText(raw);
        onChange(parse(raw));
      }}
    />
  );
}

export const parse = (raw: string): number | null => (/\d/.test(raw) ? Number(raw) : null);
