import { useState } from 'react';
import type { JournalQuery } from '../../domain/journal/journalQuery';

const KEY = 'taurus.journalViews';
type View = { name: string; filters: JournalQuery };

// shortcut: views live in this browser only, move them to the account's database if they're wanted on every device.
const load = (): View[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as View[];
  } catch {
    return [];
  }
};
const store = (v: View[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    // Private window: the views last until the page closes.
  }
};

/** Named filter sets ("Stop Crop candidates") one click away; the current filters can be saved as one. */
export function JournalViews({ filters, filtered, onPick }: { filters: JournalQuery; filtered: boolean; onPick: (f: JournalQuery) => void }) {
  const [views, setViews] = useState(load);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const save = (v: View[]) => (setViews(v), store(v));
  const add = () => {
    const n = name.trim();
    if (n) save([...views.filter((v) => v.name !== n), { name: n, filters }]);
    setNaming(false);
    setName('');
  };
  if (!views.length && !filtered) return null;
  return (
    <div className="journal-views" aria-label="Saved views">
      {views.map((v) => (
        <span key={v.name} className="journal-views__item">
          <button type="button" className="btn btn--ghost btn--xs" onClick={() => onPick(v.filters)}>
            {v.name}
          </button>
          <button type="button" className="icon-btn journal-views__x" aria-label={`Remove view ${v.name}`} onClick={() => save(views.filter((x) => x !== v))}>
            ×
          </button>
        </span>
      ))}
      {filtered &&
        (naming ? (
          <form onSubmit={(e) => (e.preventDefault(), add())}>
            <input className="input input--sm" autoFocus maxLength={40} placeholder="Name this view" aria-label="View name" value={name} onChange={(e) => setName(e.target.value)} onBlur={add} onKeyDown={(e) => e.key === 'Escape' && (setName(''), setNaming(false))} />
          </form>
        ) : (
          <button type="button" className="btn btn--ghost btn--xs" onClick={() => setNaming(true)}>
            + Save view
          </button>
        ))}
    </div>
  );
}
