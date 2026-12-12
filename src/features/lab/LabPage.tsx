import { useEffect, useMemo, useRef, useState } from 'react';
import { strategySetups } from '../../domain/analytics/strategy';
import { journalLink } from '../../domain/journal/journalQuery';
import { lessonExamples, LESSON_STAGES, RULE_AT, type Lesson, type LessonStage } from '../../domain/lessons/lessons';
import { plainError } from '../../domain/plainError';
import type { TradeRepository } from '../../domain/trades/repository';
import { tradeStatus } from '../../domain/trades/status';
import type { StandardTrade } from '../../domain/trades/types';
import { pulse } from '../../ui/motion';
import { PageHeader } from '../../ui/PageHeader';
import { PageWindow } from '../../ui/PageWindow';
import { PhotoNotes } from '../../ui/PhotoNotes';
import { fmtDate, fmtR, Icon, signTone, Spinner } from '../../ui/primitives';
import { TradeImages } from '../journal/TradeImages';
import { toShot, type Shot } from '../moments/MomentDialog';
import type { StrategyTest } from '../../domain/tests/tests';
import { TestsView } from './TestsView';
import { cleanTitle, deleteLesson, renameOnTrades, saveLesson, type LessonDraft, type LessonServices } from './saveLesson';

const STAGE_LABEL: Record<LessonStage, string> = { Note: 'Notes', Draft: 'Drafts', Rule: 'Rules' };
const STATUS_LABEL: Record<string, string> = { taken: 'Taken', missed: 'Missed', backtest: 'Backtest' };
const EMPTY: LessonDraft = { title: '', stage: 'Draft', setup: null, rule: null, from: null, link: null, notes: null };

/** Photos saved on a lesson's Notion page, shown with the same viewer as a trade's. */
const asTrade = (l: Lesson) => ({ id: l.id, source: l.source, optional: {}, currency_pair: '', setup: l.title });

/** New, or edit: a lesson as a page, with free notes and photos. */
function LessonWindow({ lesson, start, setups, live, onClose, onSave, onDelete }: {
  lesson: Lesson | null;
  start: Partial<LessonDraft>;
  setups: string[];
  live: boolean;
  onClose: () => void;
  onSave: (draft: LessonDraft, shots: Shot[]) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const [d, setD] = useState<LessonDraft>({ ...EMPTY, ...lesson, ...start });
  const [shots, setShots] = useState<Shot[]>([]);
  const [state, setState] = useState<{ kind: 'idle' | 'sending' | 'confirm' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const sending = state.kind === 'sending';
  const saveRef = useRef<HTMLButtonElement>(null);
  const set = (patch: Partial<LessonDraft>) => setD((x) => ({ ...x, ...patch }));
  const text = (v: string) => v.trim() || null;
  const addFiles = async (files: Iterable<File>) => {
    try {
      const added = await Promise.all([...files].filter((f) => f.type.startsWith('image/')).map((f) => toShot(f, 'lesson')));
      setShots((s) => [...s, ...added].slice(0, 6));
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't add that photo.") });
    }
  };
  const save = async () => {
    setState({ kind: 'sending' });
    try {
      await onSave({ ...d, title: cleanTitle(d.title), rule: text(d.rule ?? ''), notes: text(d.notes ?? ''), from: text(d.from ?? ''), link: text(d.link ?? '') }, shots);
      await pulse(saveRef.current);
      onClose();
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't save the lesson.") });
    }
  };
  const remove = async () => {
    if (state.kind !== 'confirm') return setState({ kind: 'confirm' });
    setState({ kind: 'sending' });
    try {
      await onDelete!();
      onClose();
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't delete the lesson.") });
    }
  };

  return (
    <PageWindow open title={lesson ? 'Edit lesson' : d.stage === 'Note' ? 'New note' : 'New lesson'} status={sending ? 'Saving…' : state.kind === 'error' ? 'Not saved' : undefined} onClose={onClose}>
      <div className="moment-page" onPaste={(e) => void addFiles(e.clipboardData.files)}>
        <div className="moment-page__tags">
          <span className="moment-page__group" role="radiogroup" aria-label="Stage">
            {LESSON_STAGES.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={d.stage === s} className={`tag-toggle tag-toggle--neutral ${d.stage === s ? 'is-active' : ''}`} onClick={() => set({ stage: s })} disabled={sending}>
                {s}
              </button>
            ))}
          </span>
          {setups.length > 0 && (
            <span className="moment-page__group" role="radiogroup" aria-label="Setup">
              {setups.map((s) => (
                <button key={s} type="button" role="radio" aria-checked={d.setup === s} className={`tag-toggle tag-toggle--neutral ${d.setup === s ? 'is-active' : ''}`} onClick={() => set({ setup: d.setup === s ? null : s })} disabled={sending}>
                  {s}
                </button>
              ))}
            </span>
          )}
        </div>
        <article className="moment-page__sheet">
          <input className="moment-page__title lesson-title" aria-label="Lesson" placeholder={d.stage === 'Note' ? 'What did you learn?' : 'The lesson in a few words'} value={d.title} onChange={(e) => set({ title: e.target.value })} disabled={sending} autoFocus={!lesson} maxLength={120} />
          <h3>{d.stage === 'Note' ? 'The takeaway' : 'Rule'}</h3>
          <textarea className="moment-page__text" rows={2} aria-label="Rule" placeholder={d.stage === 'Note' ? 'What would you do differently?' : 'One rule you can follow, e.g. No 2 Touch in the first 30 minutes of London'} value={d.rule ?? ''} onChange={(e) => set({ rule: e.target.value })} disabled={sending} />
          <h3>Notes</h3>
          <textarea className="moment-page__text" rows={4} aria-label="Notes" placeholder="Write freely. Paste charts with Ctrl/⌘ V." value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} disabled={sending} />
          <PhotoNotes shots={shots} onChange={setShots} onFiles={(f) => void addFiles(f)} disabled={sending} saved={live && lesson && lesson.source.datasetId !== 'local' && <TradeImages trade={asTrade(lesson)} live inline />} />
          {!live && shots.length > 0 && <span className="small muted">Demo data: photos aren't kept.</span>}
          <h3>Source</h3>
          <div className="lesson-source">
            <input className="input input--sm" aria-label="Source" placeholder="Webinar, book, mentor…" value={d.from ?? ''} onChange={(e) => set({ from: e.target.value })} disabled={sending} />
            <input className="input input--sm" aria-label="Link" placeholder="Link" value={d.link ?? ''} onChange={(e) => set({ link: e.target.value })} disabled={sending} />
          </div>
          {state.kind === 'error' && (
            <p className="notice notice--error" role="alert">
              <Icon name="alert" size={14} /> {state.message}
            </p>
          )}
        </article>
        <footer className="moment-page__foot">
          {onDelete && (
            <button className={`btn btn--ghost btn--sm ${state.kind === 'confirm' ? 'num-loss' : ''}`} onClick={() => void remove()} disabled={sending}>
              {state.kind === 'confirm' ? 'Delete it? Tap again' : 'Delete'}
            </button>
          )}
          <span style={{ marginRight: 'auto' }} />
          <button ref={saveRef} data-magnetic className="btn btn--primary btn--sm" onClick={() => void save()} disabled={sending || !cleanTitle(d.title)}>
            {sending ? (
              <>
                <Spinner /> Saving…
              </>
            ) : (
              'Save'
            )}
          </button>
        </footer>
      </div>
    </PageWindow>
  );
}

function LessonDetail({ lesson, trades, live, onEdit, onStage }: { lesson: Lesson; trades: StandardTrade[]; live: boolean; onEdit: (start?: Partial<LessonDraft>) => void; onStage: (s: LessonStage) => Promise<void> }) {
  const ex = useMemo(() => lessonExamples(lesson.title, trades), [lesson.title, trades]);
  const [busy, setBusy] = useState(false);
  const promote = async () => {
    setBusy(true);
    await onStage('Rule').finally(() => setBusy(false));
  };
  return (
    <article className="panel lesson" aria-live="polite">
      <header className="lesson__head">
        <div className="lesson__titles">
          <span className="small muted">
            {lesson.stage}
            {lesson.setup && ` · ${lesson.setup}`}
          </span>
          <h2 className="lesson__title">{lesson.title}</h2>
          {lesson.rule && <p className="lesson__rule">{lesson.rule}</p>}
        </div>
        {ex.trades.length > 0 && (
          <div className="lesson__r">
            <span className={`lesson__r-n ${signTone(ex.r)}`}>{fmtR(ex.r)}</span>
            <span className="small muted">
              {ex.trades.length} example{ex.trades.length === 1 ? '' : 's'}
            </span>
          </div>
        )}
      </header>

      {ex.trades.length > 0 && (
        <div className="lesson__groups">
          {ex.groups.map((g) => (
            <div key={g.label} className="lesson__group">
              <span className="small muted">{g.label}</span>
              <span className={`strong ${g.trades.length ? signTone(g.r) : 'muted'}`}>
                {g.trades.length ? fmtR(g.r) : '—'} <span className="small muted">{g.trades.length} trade{g.trades.length === 1 ? '' : 's'}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      {lesson.stage === 'Draft' && ex.trades.length >= RULE_AT && (
        <div className="lesson__prompt">
          <span>
            {ex.trades.length} examples so far. Make this a rule{lesson.setup ? ` for ${lesson.setup}` : ''}?
          </span>
          <button className="btn btn--primary btn--sm" onClick={() => void promote()} disabled={busy}>
            {busy ? <Spinner /> : 'Make it a rule'}
          </button>
        </div>
      )}
      {lesson.stage === 'Note' && (
        <div className="lesson__prompt">
          <span>Ready to test this against your trades?</span>
          <button className="btn btn--primary btn--sm" onClick={() => onEdit({ stage: 'Draft' })}>
            Turn into a lesson
          </button>
        </div>
      )}

      {(lesson.notes || lesson.from || lesson.link) && (
        <section className="lesson__notes">
          {lesson.notes && <p className="lesson__text">{lesson.notes}</p>}
          {(lesson.from || lesson.link) && (
            <p className="small muted">
              {lesson.from}
              {lesson.from && lesson.link && ' · '}
              {lesson.link && /^https?:\/\//i.test(lesson.link) ? (
                <a className="link" href={lesson.link} target="_blank" rel="noreferrer">
                  Open source <Icon name="external" size={12} />
                </a>
              ) : (
                lesson.link
              )}
            </p>
          )}
        </section>
      )}
      {live && lesson.source.datasetId !== 'local' && <TradeImages trade={asTrade(lesson)} live />}

      <section>
        <h3 className="lesson__sub">Examples</h3>
        {ex.trades.length ? (
          <ul className="lesson__list">
            {ex.trades.slice(0, 30).map((t) => {
              const status = tradeStatus(t);
              const row = (
                <>
                  <span className="small">{fmtDate(t.trade_date)}</span>
                  <span className="strong">{t.currency_pair}</span>
                  <span className="small muted">{STATUS_LABEL[status] ?? 'Taken'}</span>
                  <span className={`num ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</span>
                </>
              );
              return <li key={t.id}>{status === 'taken' ? <a href={journalLink({ trade: t.id })}>{row}</a> : <div>{row}</div>}</li>;
            })}
          </ul>
        ) : (
          <p className="small muted">No trades yet. Open a trade in the Journal and tap + Lesson to add it as an example.</p>
        )}
        {ex.trades.length > 30 && <p className="small muted">And {ex.trades.length - 30} more.</p>}
      </section>

      <footer className="lesson__foot">
        <button className="btn btn--sm" onClick={() => onEdit()}>
          Edit
        </button>
        {lesson.source.recordUrl && (
          <a className="link small" href={lesson.source.recordUrl} target="_blank" rel="noreferrer">
            Open in Notion <Icon name="external" size={12} />
          </a>
        )}
      </footer>
    </article>
  );
}

/** Lab › Lessons: notes become drafts, drafts with enough examples become rules. */
export function LabPage({ trades: repo, services }: { trades: TradeRepository; services: LessonServices }) {
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const [selected, setSelected] = useState<string | null>(params.get('lesson'));
  const [area, setArea] = useState<'lessons' | 'tests'>(params.has('test') || params.get('tab') === 'tests' ? 'tests' : 'lessons');
  const [tests, setTests] = useState<StrategyTest[] | null>(null);
  useEffect(() => void services.tests.list().then(setTests), [services.tests]);
  const [stage, setStage] = useState<LessonStage | null>(null);
  const [editing, setEditing] = useState<{ lesson: Lesson | null; start: Partial<LessonDraft> } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => void repo.list().then(setAll), [repo]);
  useEffect(() => void services.repo.list().then(setLessons), [services.repo]);
  const setups = useMemo(() => strategySetups(all ?? []).map((s) => s.label), [all]);
  if (!all || !lessons || !tests) return null;

  const counts = Object.fromEntries(LESSON_STAGES.map((s) => [s, lessons.filter((l) => l.stage === s).length])) as Record<LessonStage, number>;
  const current = lessons.find((l) => l.id === selected) ?? null;
  // Start on the opened lesson's stage, else drafts, else whatever has lessons.
  const tab = stage ?? current?.stage ?? (counts.Draft ? 'Draft' : counts.Rule ? 'Rule' : counts.Note ? 'Note' : 'Draft');
  const list = lessons.filter((l) => l.stage === tab).sort((a, b) => a.title.localeCompare(b.title));
  const shown = current && current.stage === tab ? current : (list[0] ?? null);
  const select = (l: Lesson) => {
    setSelected(l.id);
    history.replaceState(null, '', `#/lab?lesson=${encodeURIComponent(l.id)}`);
  };
  const reload = async () => setLessons(await services.repo.list());

  const save = async (draft: LessonDraft, existing: Lesson | null, shots: Shot[] = []) => {
    const saved = await saveLesson(draft, existing, services, shots.map(({ preview: _p, ...img }) => img));
    await reload();
    setStage(saved.stage);
    select(saved);
    if (existing && existing.title !== saved.title) {
      setNote('Renaming the lesson on its trades…');
      renameOnTrades(all, existing.title, saved.title, services)
        .then(() => repo.list().then(setAll))
        .then(() => setNote(null))
        .catch((e) => setNote(plainError(e, "Couldn't rename the lesson on every trade.")));
    }
  };

  return (
    <div className="page">
      <PageHeader
        title="Lab"
        description="What your trades and your study are teaching you, from first note to rule."
        actions={
          area === 'lessons' && (
            <button className="btn btn--primary btn--sm" onClick={() => setEditing({ lesson: null, start: { stage: tab } })}>
              + New {tab === 'Note' ? 'note' : 'lesson'}
            </button>
          )
        }
      />
      <div className="segmented lab-area" role="tablist" aria-label="Lab">
        {(['lessons', 'tests'] as const).map((a) => (
          <button
            key={a}
            role="tab"
            aria-selected={area === a}
            className={area === a ? 'is-active' : ''}
            onClick={() => {
              setArea(a);
              history.replaceState(null, '', a === 'tests' ? '#/lab?tab=tests' : '#/lab');
            }}
          >
            {a === 'lessons' ? 'Lessons' : 'Testing'}
          </button>
        ))}
      </div>
      <a className="link small" href="#/lab/editor">
        Try the new page editor (trial)
      </a>
      {note && <p className="small muted" role="status">{note}</p>}
      {area === 'tests' ? (
        <TestsView
          trades={all}
          tests={tests}
          services={services}
          reload={async () => setTests(await services.tests.list())}
          onLesson={async (id) => {
            setLessons(await services.repo.list());
            setStage('Rule');
            setSelected(id);
            setArea('lessons');
            history.replaceState(null, '', `#/lab?lesson=${encodeURIComponent(id)}`);
          }}
        />
      ) : lessons.length === 0 ? (
        <div className="empty-state panel">
          <span className="empty-state__icon">
            <Icon name="book" size={20} />
          </span>
          <h2 className="section-title">Your first lesson</h2>
          <p className="muted">
            Write what a trade or a webinar taught you. Then tag trades with it from the Journal (+ Lesson) and Tradelens adds up what it's worth across taken, missed and backtested trades.
            {services.live && ' Lessons save to a Lessons database in your Trading Centre.'}
          </p>
          <button className="btn btn--primary" onClick={() => setEditing({ lesson: null, start: {} })}>
            + New lesson
          </button>
        </div>
      ) : (
        <div className="lab-grid">
          <section className="panel lab-list" aria-label="Lessons">
            <div className="segmented segmented--block" role="radiogroup" aria-label="Stage">
              {LESSON_STAGES.map((s) => (
                <button key={s} role="radio" aria-checked={tab === s} className={tab === s ? 'is-active' : ''} onClick={() => setStage(s)}>
                  {STAGE_LABEL[s]} <span className="muted">{counts[s]}</span>
                </button>
              ))}
            </div>
            {list.map((l) => {
              const ex = lessonExamples(l.title, all);
              return (
                <button key={l.id} className={`lab-item ${shown?.id === l.id ? 'is-active' : ''}`} onClick={() => select(l)} aria-current={shown?.id === l.id}>
                  <span className="strong">{l.title}</span>
                  <span className="small muted">
                    {[l.setup, ex.trades.length ? `${ex.trades.length} example${ex.trades.length === 1 ? '' : 's'}` : l.stage === 'Note' ? l.from : 'No examples yet'].filter(Boolean).join(' · ')}
                    {ex.trades.length > 0 && <span className={`strong ${signTone(ex.r)}`}> · {fmtR(ex.r)}</span>}
                  </span>
                </button>
              );
            })}
            {!list.length && <p className="small muted lab-list__empty">No {STAGE_LABEL[tab].toLowerCase()} yet.</p>}
            {tab === 'Note' && <p className="small muted lab-list__empty">Notes from webinars and study. Turn one into a lesson when you want to test it.</p>}
          </section>
          {shown ? (
            <LessonDetail
              key={shown.id}
              lesson={shown}
              trades={all}
              live={services.live}
              onEdit={(start = {}) => setEditing({ lesson: shown, start })}
              onStage={(s) => save({ ...shown, stage: s }, shown)}
            />
          ) : (
            <div className="panel lesson lesson--empty">
              <p className="muted">Pick a lesson, or make a new one.</p>
            </div>
          )}
        </div>
      )}
      {editing && (
        <LessonWindow
          lesson={editing.lesson}
          start={editing.start}
          setups={setups}
          live={services.live}
          onClose={() => setEditing(null)}
          onSave={(draft, shots) => save(draft, editing.lesson, shots)}
          onDelete={
            editing.lesson
              ? async () => {
                  await deleteLesson(editing.lesson!, services);
                  setSelected(null);
                  await reload();
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
