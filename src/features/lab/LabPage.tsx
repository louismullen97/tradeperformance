import { ClipsView } from '../clips/ClipsView';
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
import { LazyPageEditor } from '../../ui/LazyPageEditor';
import { fmtDate, fmtR, Icon, signTone, Spinner } from '../../ui/primitives';
import { TradeImages } from '../journal/TradeImages';
import { pageLabel, type PageRow } from '../../domain/pages/pages';
import { PagesView } from './PagesView';
import { ProjectsView } from './ProjectsView';
import { labProjectFor, projectFindings, projectScope } from '../../domain/lab/projects';
import { cleanTitle, deleteLesson, renameOnTrades, saveLesson, type LessonDraft, type LessonServices } from './saveLesson';

const STAGE_LABEL: Record<LessonStage, string> = { Note: 'Notes', Draft: 'Drafts', Rule: 'Rules' };
const STATUS_LABEL: Record<string, string> = { taken: 'Taken', missed: 'Missed', backtest: 'Backtest' };
const EMPTY: LessonDraft = { title: '', stage: 'Draft', setup: null, rule: null, from: null, link: null, notes: null };

/** Photos saved on a lesson's Notion page (or the one it was moved from), shown with the trade viewer. */
const notionOf = (l: Lesson) => (l.source.kind === 'notion' ? l : l.movedFrom);
const asTrade = (l: Lesson) => {
  const n = notionOf(l)!;
  return { id: n.id, source: n.source, optional: {}, currency_pair: '', setup: l.title };
};
const hasNotionPhotos = (l: Lesson, live: boolean) => live && notionOf(l)?.source.kind === 'notion' && notionOf(l)!.source.datasetId !== 'local';

/** New, or edit: a lesson as a page you write freely (photos, bold, lists), saved in Tradelens. */
function LessonWindow({ lesson, start, setups, pages, live, onClose, onSave, onDelete }: {
  lesson: Lesson | null;
  start: Partial<LessonDraft>;
  setups: string[];
  /** Lab pages a lesson can come from, newest first. */
  pages: PageRow[];
  live: boolean;
  onClose: () => void;
  onSave: (draft: LessonDraft) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const [d, setD] = useState<LessonDraft>({ ...EMPTY, ...lesson, ...start });
  const [state, setState] = useState<{ kind: 'idle' | 'sending' | 'confirm' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const sending = state.kind === 'sending';
  const saveRef = useRef<HTMLButtonElement>(null);
  const set = (patch: Partial<LessonDraft>) => setD((x) => ({ ...x, ...patch }));
  const text = (v: string) => v.trim() || null;
  const save = async () => {
    setState({ kind: 'sending' });
    try {
      await onSave({ ...d, title: cleanTitle(d.title), rule: text(d.rule ?? ''), notes: text(d.notes ?? ''), from: text(d.from ?? ''), link: text(d.link ?? '') });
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
  // A new rule from a Lab project starts with the project's numbers as its notes.
  const doc = useMemo(() => {
    const notes = lesson ? lesson.notes : start.notes;
    return lesson?.doc ?? (notes ? notes.split('\n').filter((l) => l.trim()).map((l) => ({ type: 'paragraph', content: l })) : []);
  }, [lesson]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <PageWindow open title={lesson ? 'Edit lesson' : d.stage === 'Note' ? 'New note' : 'New lesson'} status={sending ? 'Saving…' : state.kind === 'error' ? 'Not saved' : undefined} onClose={onClose}>
      <div className="moment-page">
        <div className="moment-page__tags lesson-pick">
          <div className="segmented segmented--pills" role="radiogroup" aria-label="Stage">
            {LESSON_STAGES.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={d.stage === s} className={d.stage === s ? 'is-active' : ''} onClick={() => set({ stage: s })} disabled={sending}>
                {s}
              </button>
            ))}
          </div>
          {setups.length > 0 && (
            <span className="moment-page__group lesson-pick__setups" role="radiogroup" aria-label="Setup">
              <span className="small muted">Setup</span>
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
          <LazyPageEditor doc={doc} remote={live} placeholder="Write freely: paste charts, select text for bold or italic, / for lists" onChange={(next, plain) => set({ doc: next, notes: plain })} />
          {lesson && hasNotionPhotos(lesson, live) && <TradeImages trade={asTrade(lesson)} live inline />}
          <h3>Source</h3>
          {pages.length > 0 && (
            <select className="input input--sm lesson-source__page" aria-label="From a page" value={d.pageId ?? ''} onChange={(e) => set({ pageId: e.target.value || null })} disabled={sending}>
              <option value="">Not from a Lab page</option>
              {pages.map((p) => (
                <option key={p.id} value={p.id}>
                  {pageLabel(p, fmtDate)}
                </option>
              ))}
            </select>
          )}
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
          <button ref={saveRef} className="btn btn--primary btn--sm" onClick={() => void save()} disabled={sending || !cleanTitle(d.title)}>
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

function LessonDetail({ lesson, trades, live, page, onPage, onEdit, onStage }: {
  lesson: Lesson;
  trades: StandardTrade[];
  live: boolean;
  /** The Lab page it came from, if it's still there. */
  page?: PageRow;
  onPage: (id: string) => void;
  onEdit: (start?: Partial<LessonDraft>) => void;
  onStage: (s: LessonStage) => Promise<void>;
}) {
  const ex = useMemo(() => lessonExamples(lesson.title, trades), [lesson.title, trades]);
  const taken = ex.groups[0];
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
            {/* Real R leads; missed and test R are what it would have made, shown in the groups below. */}
            <span className={`lesson__r-n ${signTone(taken.trades.length ? taken.r : ex.r)}`}>{fmtR(taken.trades.length ? taken.r : ex.r)}</span>
            <span className="small muted">
              {taken.trades.length ? `${taken.trades.length} taken` : 'would have made'} · {ex.trades.length} example{ex.trades.length === 1 ? '' : 's'}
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
          {ex.r > 0 ? (
            <>
              <span>
                {ex.trades.length} examples, {fmtR(ex.r)} so far. Make this a rule{lesson.setup ? ` for ${lesson.setup}` : ''}?
              </span>
              <button className="btn btn--primary btn--sm" onClick={() => void promote()} disabled={busy}>
                {busy ? <Spinner /> : 'Make it a rule'}
              </button>
            </>
          ) : (
            <span>
              {ex.trades.length} examples, {fmtR(ex.r)} so far: not a rule yet. Keep testing it, or rethink it.
            </span>
          )}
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

      {page && (
        <button type="button" className="lesson__page" onClick={() => onPage(page.id)}>
          <Icon name="book" size={14} />
          <span>
            <span className="small muted">From</span> {pageLabel(page, fmtDate)}
          </span>
        </button>
      )}
      {(lesson.notes || lesson.doc?.length || lesson.from || lesson.link) && (
        <section className="lesson__notes">
          {lesson.doc?.length ? <LazyPageEditor key={lesson.notes ?? ''} doc={lesson.doc} remote={live} editable={false} /> : lesson.notes && <p className="lesson__text">{lesson.notes}</p>}
          {((lesson.from && !page) || lesson.link) && (
            <p className="small muted">
              {!page && lesson.from}
              {!page && lesson.from && lesson.link && ' · '}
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
      {hasNotionPhotos(lesson, live) && <TradeImages trade={asTrade(lesson)} live />}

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
              const lab = status === 'backtest' ? labProjectFor(t.source.datasetId) : null;
              const href = status === 'taken' ? journalLink({ trade: t.id }) : lab ? projectScope(lab.datasetId).journal : status === 'missed' ? '#/missed' : null;
              return <li key={t.id}>{href ? <a href={href}>{row}</a> : <div>{row}</div>}</li>;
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
        {notionOf(lesson)?.source.recordUrl && (
          <a className="link small" href={notionOf(lesson)!.source.recordUrl} target="_blank" rel="noreferrer">
            Open in Notion <Icon name="external" size={12} />
          </a>
        )}
      </footer>
    </article>
  );
}

type Area = 'knowledge' | 'pages' | 'tests';
const AREA_LABEL: Record<Area, string> = { knowledge: 'Knowledge', pages: 'Pages', tests: 'Testing' };

/** Lab: Knowledge (notes become drafts, drafts with enough examples become rules), Pages and Testing. */
export function LabPage({ trades: repo, services }: { trades: TradeRepository; services: LessonServices }) {
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const [selected, setSelected] = useState<string | null>(params.get('lesson'));
  const [area, setArea] = useState<Area>(params.has('lesson') || params.get('tab') === 'knowledge' ? 'knowledge' : params.get('tab') === 'pages' ? 'pages' : 'tests');
  const [newPage, setNewPage] = useState(0);
  const [newProject, setNewProject] = useState(0);
  const [openPage, setOpenPage] = useState<string | null>(params.get('page'));
  const [stage, setStage] = useState<LessonStage | null>(null);
  const [editing, setEditing] = useState<{ lesson: Lesson | null; start: Partial<LessonDraft> } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [shelf, setShelf] = useState<'lessons' | 'clips'>(params.get('shelf') === 'clips' ? 'clips' : 'lessons');
  const detailRef = useRef<HTMLDivElement>(null);
  useEffect(() => void repo.list().then(setAll), [repo]);
  // Links into the Lab while you're already in it (a lesson's page, an adopted project's rule) switch tab too.
  useEffect(() => {
    const onHash = () => {
      const q = new URLSearchParams(location.hash.split('?')[1] ?? '');
      if (!location.hash.startsWith('#/lab') || location.hash.startsWith('#/lab/')) return;
      setArea(q.has('lesson') || q.has('rule') || q.get('tab') === 'knowledge' ? 'knowledge' : q.get('tab') === 'pages' ? 'pages' : 'tests');
      if (q.get('lesson')) setSelected(q.get('lesson'));
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  // An adopted project's "Write the rule": a new Rule with the project's numbers and its best conditions as notes.
  const ruleFrom = params.get('rule');
  useEffect(() => {
    const p = ruleFrom ? labProjectFor(ruleFrom) : null;
    if (!p || !all) return;
    const f = projectFindings(all, p);
    const notes = [`From the Lab project “${p.name}”:`, ...f.lines].join('\n');
    setEditing({ lesson: null, start: { stage: 'Rule', setup: f.setup, notes, from: `Lab: ${p.name}`, link: `${location.origin}${location.pathname}${projectScope(p.datasetId).performance}` } });
    history.replaceState(null, '', '#/lab?tab=knowledge');
  }, [ruleFrom, all]);
  const reload = async () => setLessons(await services.repo.list());
  useEffect(() => {
    void reload();
    // Lessons saved on another device arrive with the pages sync.
    void services.pages.pull().then(reload);
    return services.pages.subscribe(() => void reload());
  }, [services.repo, services.pages]); // eslint-disable-line react-hooks/exhaustive-deps
  const setups = useMemo(() => strategySetups(all ?? []).map((s) => s.label), [all]);
  if (!all || !lessons) return null;

  const counts = Object.fromEntries(LESSON_STAGES.map((s) => [s, lessons.filter((l) => l.stage === s).length])) as Record<LessonStage, number>;
  const current = lessons.find((l) => l.id === selected) ?? null;
  // Start on the opened lesson's stage, else drafts, else whatever has lessons.
  const tab = stage ?? current?.stage ?? (counts.Draft ? 'Draft' : counts.Rule ? 'Rule' : counts.Note ? 'Note' : 'Draft');
  const list = lessons.filter((l) => l.stage === tab).sort((a, b) => a.title.localeCompare(b.title));
  const shown = current && current.stage === tab ? current : (list[0] ?? null);
  const select = (l: Lesson, scroll = false) => {
    setSelected(l.id);
    history.replaceState(null, '', `#/lab?lesson=${encodeURIComponent(l.id)}`);
    // Phones stack the list above the lesson: bring the lesson into view.
    if (scroll && matchMedia('(max-width: 860px)').matches) requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const goTo = (a: Area) => {
    setOpenPage(null);
    setArea(a);
    history.replaceState(null, '', a === 'tests' ? '#/lab' : `#/lab?tab=${a}`);
  };

  const save = async (draft: LessonDraft, existing: Lesson | null) => {
    const saved = saveLesson(draft, existing, services);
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
        description="Test ideas away from your live stats, keep what you learn, and turn what works into rules."
        actions={
          area === 'tests' ? (
            services.live && (
              <button className="btn btn--primary btn--sm" onClick={() => setNewProject((n) => n + 1)}>
                + New project
              </button>
            )
          ) : area === 'knowledge' && shelf === 'clips' ? null : area === 'knowledge' ? (
            <button className="btn btn--primary btn--sm" onClick={() => setEditing({ lesson: null, start: { stage: tab } })}>
              + New {tab === 'Note' ? 'note' : 'lesson'}
            </button>
          ) : area === 'pages' ? (
            <button className="btn btn--primary btn--sm" onClick={() => setNewPage((n) => n + 1)}>
              + New page
            </button>
          ) : null
        }
      />
      <div className="segmented lab-area" role="tablist" aria-label="Lab">
        {(['tests', 'knowledge', 'pages'] as const).map((a) => (
          <button key={a} role="tab" aria-selected={area === a} className={area === a ? 'is-active' : ''} onClick={() => goTo(a)}>
            {AREA_LABEL[a]}
          </button>
        ))}
      </div>
      {note && <p className="small muted" role="status">{note}</p>}
      {area === 'tests' ? (
        <>
        <ProjectsView trades={all} repo={repo} live={services.live} newAt={newProject} onTrades={() => void repo.list().then(setAll)} />
        </>
      ) : area === 'pages' ? (
        <PagesView
          store={services.pages}
          remote={services.live}
          newAt={newPage}
          openId={openPage}
          onLesson={(id) => {
            setOpenPage(null);
            setStage(null);
            goTo('knowledge');
            setSelected(id);
            history.replaceState(null, '', `#/lab?lesson=${encodeURIComponent(id)}`);
          }}
        />
      ) : (
        <>
        <div className="segmented lab-shelf" role="tablist" aria-label="Knowledge">
          {(['lessons', 'clips'] as const).map((k) => (
            <button
              key={k}
              role="tab"
              aria-selected={shelf === k}
              className={shelf === k ? 'is-active' : ''}
              onClick={() => {
                setShelf(k);
                history.replaceState(null, '', k === 'clips' ? '#/lab?tab=knowledge&shelf=clips' : '#/lab?tab=knowledge');
              }}
            >
              {k === 'lessons' ? 'Lessons' : 'Clips'}
            </button>
          ))}
        </div>
        {shelf === 'clips' ? (
          <ClipsView />
        ) : lessons.length === 0 ? (
        <div className="empty-state panel">
          <span className="empty-state__icon">
            <Icon name="book" size={20} />
          </span>
          <h2 className="section-title">Your first lesson</h2>
          <p className="muted">Write what a trade or a webinar taught you. Then tag trades with it from the Journal (+ Lesson) and Tradelens adds up what it's worth across taken, missed and backtested trades.</p>
          <button className="btn btn--primary" onClick={() => setEditing({ lesson: null, start: {} })}>
            + New lesson
          </button>
        </div>
      ) : (
        <div className="lab-grid">
          <section className="panel lab-list" aria-label="Knowledge">
            <div className="segmented segmented--block" role="radiogroup" aria-label="Stage">
              {LESSON_STAGES.map((s) => (
                <button key={s} role="radio" aria-checked={tab === s} className={tab === s ? 'is-active' : ''} onClick={() => setStage(s)}>
                  {STAGE_LABEL[s]} <span className="lab-list__n">{counts[s]}</span>
                </button>
              ))}
            </div>
            {list.map((l) => {
              const ex = lessonExamples(l.title, all);
              return (
                <button key={l.id} className={`lab-item ${shown?.id === l.id ? 'is-active' : ''}`} onClick={() => select(l, true)} aria-current={shown?.id === l.id}>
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
          <div ref={detailRef} className="lab-detail">
            {shown ? (
              <LessonDetail
                key={shown.id}
                lesson={shown}
                trades={all}
                live={services.live}
                page={shown.pageId ? services.pages.get(shown.pageId) : undefined}
                onPage={(id) => {
                  goTo('pages');
                  setOpenPage(id);
                }}
                onEdit={(start = {}) => setEditing({ lesson: shown, start })} onStage={(s) => save({ ...shown, stage: s }, shown)} />
            ) : (
              <div className="panel lesson lesson--empty">
                <p className="muted">Pick a lesson, or make a new one.</p>
              </div>
            )}
          </div>
        </div>
        )}
        </>
      )}
      {editing && (
        <LessonWindow
          lesson={editing.lesson}
          start={editing.start}
          setups={setups}
          pages={services.pages.list('page')}
          live={services.live}
          onClose={() => setEditing(null)}
          onSave={(draft) => save(draft, editing.lesson)}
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
