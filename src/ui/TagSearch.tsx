import { useState } from 'react';
import { existingTag, findTags } from '../domain/clips/clips';
import { Icon } from './primitives';

/**
 * A short tag picker: the tags on this item, a few recent ones to tap, and a search that offers tags you already
 * have (however they're spelled) before it lets you make a new one. Never shows the whole list at once.
 */
export function TagSearch({ label, options, recent, value, onChange }: { label: string; options: string[]; recent: string[]; value: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState('');
  const has = (t: string) => value.some((v) => v.toLowerCase() === t.toLowerCase());
  const add = (t: string) => {
    if (!has(t)) onChange([...value, t]);
    setQ('');
  };
  const matches = findTags(q, options).filter((t) => !has(t));
  const exact = existingTag(q, options);
  const typed = q.trim();
  const quick = recent.filter((t) => !has(t)).slice(0, 6);
  return (
    <div className="daily-field tag-search">
      <span className="label">{label}</span>
      <div className="tag-picker">
        {value.map((t) => (
          <button key={t} type="button" className="tag-toggle tag-toggle--neutral is-active" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}>
            <Icon name="check" size={11} />
            {t}
          </button>
        ))}
        {!typed &&
          quick.map((t) => (
            <button key={t} type="button" className="tag-toggle tag-toggle--neutral" onClick={() => add(t)}>
              + {t}
            </button>
          ))}
      </div>
      <form
        className="tag-search__form"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed) add(exact ?? matches[0] ?? typed);
        }}
      >
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search or add…" aria-label={`Search ${label.toLowerCase()}`} />
      </form>
      {typed && (
        <div className="tag-picker" role="listbox" aria-label="Matching tags">
          {matches.map((t) => (
            <button key={t} type="button" role="option" aria-selected={false} className="tag-toggle tag-toggle--neutral" onClick={() => add(t)}>
              {t}
            </button>
          ))}
          {!exact && (
            <button type="button" className="tag-picker__more" onClick={() => add(typed)}>
              Create “{typed}”
            </button>
          )}
        </div>
      )}
    </div>
  );
}
