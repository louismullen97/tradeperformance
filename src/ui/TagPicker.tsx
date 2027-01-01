import { useState } from 'react';
import { Icon } from './primitives';
import { hiddenTags, hideKey, setTagHidden } from '../domain/tags/hidden';
import { offerUndo } from './UndoToast';
import { grouped, listOfPicker, tagGroups } from '../domain/tags/groups';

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
  suggested,
}: {
  label: string;
  tone: 'gain' | 'loss' | 'neutral';
  options: string[];
  value: string[];
  onChange: (v: string[]) => void;
  /** Per-tag tone, e.g. good and bad behaviours in one picker. */
  toneOf?: (tag: string) => 'gain' | 'loss' | 'neutral';
  /** Tags to show first (e.g. the ones used with the chosen setup, with how often); the rest sit under "More tags". */
  suggested?: { tag: string; count: number }[] | null;
}) {
  const [draft, setDraft] = useState('');
  const [more, setMore] = useState(false);
  const [hidden, setHidden] = useState(hiddenTags);
  // A tag taken off the list stays wherever a trade already holds it.
  // '*' is a tag removed everywhere from Settings → Tags.
  const all = [...new Set([...options.filter((t) => !hidden.includes(hideKey(label, t)) && !hidden.includes(hideKey('*', t))), ...value])];
  const [groups] = useState(() => tagGroups().filter((g) => !g.list || !listOfPicker(label) || g.list === listOfPicker(label)));
  const hide = (t: string) => {
    setTagHidden(label, t, true);
    setHidden(hiddenTags());
    offerUndo(`Removed "${t}" from ${label}`, () => (setTagHidden(label, t, false), setHidden(hiddenTags())));
  };
  const toggle = (t: string) => onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t]);
  const count = new Map(suggested?.map((s) => [s.tag, s.count]));
  // Picked tags always stay in view, so changing the setup never hides a choice.
  const first = suggested ? [...new Set([...suggested.map((s) => s.tag), ...value])].filter((t) => all.includes(t)) : all;
  const rest = suggested ? all.filter((t) => !first.includes(t)) : [];
  // Typing searches every tag, so you find the one you meant instead of adding a near-copy.
  const q = norm(draft);
  const shown = q ? all.filter((t) => norm(t).includes(q)) : more ? [...first, ...rest] : first;
  const exact = !!q && all.some((t) => norm(t) === q);
  return (
    <div className="daily-field">
      <span className="label">{label}</span>
      <div className="tag-picker">
        {(q ? [{ name: '', tags: shown }] : grouped(shown, groups)).flatMap((g) => [
          g.name && <span key={`h:${g.name}`} className="tag-picker__group">{g.name}</span>,
          ...g.tags.map((t) => (
          <button key={`${g.name}:${t}`} className={`tag-toggle tag-toggle--${toneOf?.(t) ?? tone} ${value.includes(t) ? 'is-active' : ''}`} aria-pressed={value.includes(t)} onClick={() => toggle(t)}>
            {value.includes(t) && <Icon name="check" size={11} />}
            {t}
            {!!count.get(t) && <span className="tag-toggle__count">{count.get(t)}</span>}
            {!value.includes(t) && (
              <span
                role="button"
                tabIndex={0}
                className="tag-toggle__remove"
                aria-label={`Remove ${t} from the list`}
                title="Remove from this list (trades that have it keep it)"
                onClick={(e) => (e.stopPropagation(), hide(t))}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), e.stopPropagation(), hide(t))}
              >
                ×
              </span>
            )}
          </button>
          )),
        ])}
        {q && !shown.length && <span className="small muted">No tag matches. Press Enter to add “{draft.trim()}”.</span>}
        {q && shown.length > 0 && !exact && <span className="small muted">Enter adds “{draft.trim()}” as a new tag.</span>}
        {rest.length > 0 && !q && (
          <button type="button" className="tag-picker__more" aria-expanded={more} onClick={() => setMore((m) => !m)}>
            {more ? 'Fewer tags' : `More tags (${rest.length})`}
          </button>
        )}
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
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={more ? 'Search or add' : '+ Add tag'} aria-label={`Add a ${label.toLowerCase()} tag`} />
        </form>
      </div>
    </div>
  );
}
