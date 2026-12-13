import { useContext, useEffect, useRef, useState } from 'react';
import { hasLesson, lessonExamples, lessonsOf, type Lesson } from '../../domain/lessons/lessons';
import { plainError } from '../../domain/plainError';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import { fmtR, signTone } from '../../ui/primitives';
import { cleanTitle, ensureLessonsColumn, LessonsContext, saveLesson, type LessonServices } from './saveLesson';

/**
 * The trade's lessons, and "+ Lesson" to add one: pick a lesson, or type a new name to make a draft.
 * Tags save in the background, like any other edit.
 */
export function LessonChip({ t, all, onEdit }: { t: StandardTrade; all?: StandardTrade[]; onEdit: (t: StandardTrade, changes: Record<string, TradeFieldValue>) => void }) {
  const services = useContext(LessonsContext);
  return services ? <Chip t={t} all={all} onEdit={onEdit} services={services} /> : null;
}

function Chip({ t, all, onEdit, services }: { t: StandardTrade; all?: StandardTrade[]; onEdit: (t: StandardTrade, changes: Record<string, TradeFieldValue>) => void; services: LessonServices }) {
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => void services.repo.list().then(setLessons), [services.repo, open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const mine = lessonsOf(t);
  const set = async (names: string[]) => {
    setError(null);
    try {
      await ensureLessonsColumn(t, services);
      onEdit(t, { lessons: names.length ? names : null });
    } catch (e) {
      setError(plainError(e, "Couldn't save the lesson on this trade."));
    }
  };
  const add = (title: string) => {
    setOpen(false);
    setQ('');
    if (!hasLesson(t, title)) void set([...mine, title]);
  };
  const create = () => {
    const title = cleanTitle(q);
    if (!title) return;
    add(title);
    // The lesson page is made alongside, as a draft for this setup.
    Promise.resolve()
      .then(() => saveLesson({ title, stage: 'Draft', setup: t.setup || null, rule: null, from: null, link: null, notes: null }, null, services))
      .catch((e) => setError(plainError(e, "Tagged the trade, but couldn't make the lesson page.")));
  };
  const words = q.trim().toLowerCase();
  const matches = lessons.filter((l) => !hasLesson(t, l.title) && (!words || l.title.toLowerCase().includes(words))).slice(0, 5);
  const same = lessons.find((l) => l.title.toLowerCase() === cleanTitle(q).toLowerCase());
  const exact = !!same;
  // Enter picks the lesson typed exactly, else makes the typed one, else takes the first.
  const enter = () => (same ? add(same.title) : words ? create() : matches[0] && add(matches[0].title));

  return (
    <div className="lesson-chip" ref={ref}>
      {mine.map((name) => {
        const l = lessons.find((x) => x.title.toLowerCase() === name.trim().toLowerCase());
        return (
          <span key={name} className="lesson-chip__tag">
            {l ? <a href={`#/lab?lesson=${encodeURIComponent(l.id)}`}>{name}</a> : <span>{name}</span>}
            <button type="button" aria-label={`Remove ${name}`} onClick={() => void set(mine.filter((n) => n !== name))}>
              ×
            </button>
          </span>
        );
      })}
      <button type="button" className={`btn btn--sm btn--pill ${open ? 'is-on' : ''}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        + Lesson
      </button>
      {open && (
        <div className="lesson-chip__pop" role="dialog" aria-label="Add to a lesson">
          <input
            className="input input--sm"
            aria-label="Find or make a lesson"
            placeholder="Find or make a lesson…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') enter();
              if (e.key === 'Escape') setOpen(false);
            }}
            autoFocus
          />
          {matches.map((l) => {
            const ex = lessonExamples(l.title, all ?? []);
            return (
              <button key={l.id} type="button" className="lesson-chip__opt" onClick={() => add(l.title)}>
                <span className="strong">{l.title}</span>
                <span className="small muted">
                  {l.stage}
                  {ex.trades.length > 0 && (
                    <>
                      {' '}· {ex.trades.length} examples · <span className={signTone(ex.r)}>{fmtR(ex.r)}</span>
                    </>
                  )}
                </span>
              </button>
            );
          })}
          {words && !exact && (
            <button type="button" className="lesson-chip__opt" onClick={create}>
              <span>+ New lesson “{cleanTitle(q)}”</span>
              <span className="small muted">Saved as a draft</span>
            </button>
          )}
          {!words && !matches.length && <p className="small muted">Type a lesson, e.g. “Wait for the H1 close”.</p>}
        </div>
      )}
      {error && <span className="small num-loss">{error}</span>}
    </div>
  );
}
