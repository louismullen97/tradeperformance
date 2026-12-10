import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Shot } from '../features/moments/MomentDialog';
import { Icon } from './primitives';

/**
 * A "Photos" dropdown on a page: each photo full width with a note under it, read top to bottom like
 * the rest of the page. Paste anywhere on the page or choose files; the note is saved as the
 * photo's caption. `saved` shows photos already on the page above the new ones.
 */
export function PhotoNotes({
  shots,
  onChange,
  onFiles,
  saved,
  savedCount = 0,
  disabled,
  max = 6,
}: {
  shots: Shot[];
  onChange: (shots: Shot[]) => void;
  onFiles: (files: FileList) => void;
  saved?: ReactNode;
  savedCount?: number;
  disabled?: boolean;
  max?: number;
}) {
  const [open, setOpen] = useState(shots.length + savedCount > 0);
  const count = useRef(shots.length);
  const last = useRef<HTMLElement>(null);

  // A new photo opens the dropdown and glides it into view.
  useEffect(() => {
    if (shots.length > count.current) {
      setOpen(true);
      requestAnimationFrame(() => last.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
    }
    count.current = shots.length;
  }, [shots.length]);

  useEffect(() => {
    if (savedCount) setOpen(true);
  }, [savedCount]);

  const total = shots.length + savedCount;
  return (
    <details className="photos" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <Icon name="image" size={15} />
        Photos
        {total > 0 && <span className="photos__count">{total}</span>}
        <Icon name="chevronDown" size={12} className="photos__chevron" />
      </summary>
      <div className="photos__list">
        {saved}
        {shots.map((s, i) => (
          <figure key={s.filename} className="photos__item" ref={i === shots.length - 1 ? last : undefined}>
            <img src={s.preview} alt={s.caption || `New photo ${i + 1}`} />
            <button type="button" className="icon-btn photos__remove" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(shots.filter((x) => x !== s))} disabled={disabled}>
              <Icon name="x" size={12} />
            </button>
            <textarea
              className="moment-page__text photos__note"
              rows={1}
              aria-label={`Notes on photo ${i + 1}`}
              placeholder="Notes on this photo"
              maxLength={2000}
              value={s.caption ?? ''}
              onChange={(e) => onChange(shots.map((x) => (x === s ? { ...x, caption: e.target.value } : x)))}
              disabled={disabled}
            />
          </figure>
        ))}
        {shots.length < max && (
          <label className="photos__add">
            <Icon name="image" size={16} />
            <span>Paste a photo (Ctrl/⌘ V) or choose one</span>
            <input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && onFiles(e.target.files)} disabled={disabled} />
          </label>
        )}
      </div>
    </details>
  );
}
