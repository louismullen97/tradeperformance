import { useEffect, useRef, type ReactNode } from 'react';
import type { Shot } from '../features/moments/MomentDialog';
import { Icon } from './primitives';

/**
 * Photos as part of the page: each one full width with a note under it, read top to bottom like the
 * rest of the page. Paste anywhere on the page or choose files; the note is saved as the photo's
 * caption. `saved` shows photos already on the page above the new ones.
 */
export function PhotoNotes({
  shots,
  onChange,
  onFiles,
  saved,
  disabled,
  max = 6,
}: {
  shots: Shot[];
  onChange: (shots: Shot[]) => void;
  onFiles: (files: FileList) => void;
  saved?: ReactNode;
  disabled?: boolean;
  max?: number;
}) {
  const count = useRef(shots.length);
  const lastNote = useRef<HTMLTextAreaElement>(null);

  // A new photo glides into view and its note takes the cursor, so you just keep typing.
  useEffect(() => {
    if (shots.length > count.current)
      requestAnimationFrame(() => {
        lastNote.current?.closest('figure')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        lastNote.current?.focus({ preventScroll: true });
      });
    count.current = shots.length;
  }, [shots.length]);

  return (
    <div className="photos">
      {saved}
      {shots.map((s, i) => (
        <figure key={s.filename} className="photos__item">
          <img src={s.preview} alt={s.caption || `New photo ${i + 1}`} />
          <button type="button" className="icon-btn photos__remove" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(shots.filter((x) => x !== s))} disabled={disabled}>
            <Icon name="x" size={12} />
          </button>
          <textarea
            ref={i === shots.length - 1 ? lastNote : undefined}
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
          <Icon name="image" size={14} />
          Paste or add a photo
          <input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && onFiles(e.target.files)} disabled={disabled} />
        </label>
      )}
    </div>
  );
}
