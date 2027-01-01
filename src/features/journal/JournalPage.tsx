import type { PageStore } from '../../sources/http/pages';
import { TradeTopics } from '../lab/TopicView';
import type { LocalStorageRows } from '../../domain/centre/playbook';
import { momentDay, momentTime, tradeMoment, type Moment } from '../../domain/moments/moments';
import { filterTrades, journalLink, parseJournalQuery, type JournalQuery } from '../../domain/journal/journalQuery';
import { TradeFilters } from './TradeFilters';
import { REVIEW_STATUS, reviewState, type ReviewState } from '../../domain/review/tradeReview';
import { AddPhotos, TradeImages } from './TradeImages';
import { AddToTest, Categories, EditDetails } from './TradeEdit';
import { plainError } from '../../domain/plainError';
import { ensureColumn, trashPage } from '../../sources/http/reviewPublisher';
import { TradeAssessment } from '../review/RatingReview';
import { StepBar } from '../review/WeeklyFlow';
import { useTradeEditing, type TradeEditing } from '../review/useTradeEditing';
import { PageWindow } from '../../ui/PageWindow';
import { FollowUpCharts } from './FollowUpCharts';
import { LessonChip } from '../lab/LessonChip';
import type { DataSourceConnector } from '../../domain/source/types';
import type { TradeSync } from '../../domain/trades/writeback';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPlace, useFlip } from '../../ui/motion';
import { TRADE_FIELDS } from '../../domain/fields/registry';
import { TAG_FIELDS, tagsOf } from '../../domain/tags/tags';
import type { TradeRepository } from '../../domain/trades/repository';
import { openOnly, takenOnly, tradeStatus } from '../../domain/trades/status';
import { liveOpen, projectCopies } from '../../domain/lab/projects';
import type { ProjectScope } from '../../domain/lab/projects';
import { CloseTradeDialog } from './CloseTradeDialog';
import { BulkBar } from './BulkBar';
import { JournalViews } from './JournalViews';
import { amountOf, outcomeOf, summarise, type Outcome } from '../../domain/trades/summary';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import { PageHeader } from '../../ui/PageHeader';
import { NotesEditor } from '../../ui/NotesEditor';
import { Badge, fmtAmount, fmtDate, fmtPct, fmtR, fmtRisk, Icon, signTone, Stat } from '../../ui/primitives';

type SortKey = 'trade_date' | 'result_r' | 'profit_loss_percentage' | 'risk_percentage';
type Filters = JournalQuery;
const STATE_BADGE: Record<ReviewState, string> = { pending: 'badge--warning', ready: 'badge--info', reviewed: 'badge--positive' };

const OUTCOME_LABEL: Record<Outcome, string> = { win: 'Win', loss: 'Loss', breakeven: 'BE' };
const OUTCOME_TONE = { win: 'positive', loss: 'negative', breakeven: 'neutral' } as const;

const optionalText = (t: StandardTrade, key: string) => {
  const v = t.optional[key];
  return typeof v === 'string' ? v : null;
};


function formatOptional(v: TradeFieldValue, key: string) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) {
    if (key === 'screenshots')
      return v.map((url, i) => (
        <a key={url} className="link" href={url} target="_blank" rel="noreferrer">
          Link {i + 1} <Icon name="external" size={12} />
        </a>
      ));
    return v.join(', ');
  }
  if (key === 'date_closed') return fmtDate(String(v));
  if (key === 'direction') return v === 'long' ? 'Long' : v === 'short' ? 'Short' : String(v);
  return String(v);
}

/** The trade page's two short detail lists; every other field sits under "More details". */
const TRADE_KEYS = ['timeframe', 'entry_type', 'stop_loss_pips'];
const CONTEXT_KEYS = ['account', 'trade_grade', 'trading_session'];

/** Tags the assessment doesn't edit: the general tags column and custom tag columns. */
/** Ticks the trade as a model example for its setup's trading plan, adding a "Trading plan" checkbox column to the journal the first time. */
/** The trade's notes as a page: saved as you type (to Notion's Notes column, or the Tradelens journal), formatting kept in Tradelens. */
function TradeNotes({ t, sync, onEdit }: { t: StandardTrade; sync: TradeSync; onEdit: (t: StandardTrade, changes: Record<string, TradeFieldValue>) => void }) {
  // A Notion journal without a Notes column would lose what's written here at the next sync.
  const [canWrite, setCanWrite] = useState(t.source.kind !== 'notion');
  useEffect(() => void (t.source.kind === 'notion' && sync.columns(t).then((c) => setCanWrite(!!c.trade_notes))), [t.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const latest = useRef({ t, onEdit, text: optionalText(t, 'trade_notes') ?? '' });
  latest.current = { ...latest.current, t, onEdit };
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const send = () => {
    const { t: now, onEdit: edit, text } = latest.current;
    if (text !== (optionalText(now, 'trade_notes') ?? '')) edit(now, { trade_notes: text || null });
  };
  // Leaving the trade sends what's still waiting.
  useEffect(() => () => (clearTimeout(timer.current), send()), []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!canWrite) return <p className={latest.current.text ? '' : 'muted'}>{latest.current.text || 'No notes. Add a Notes column to this journal in Notion to write them here.'}</p>;
  return (
    <NotesEditor
      bodyId={`trade:${t.id}`}
      text={latest.current.text}
      placeholder="No notes yet. Write here, paste charts, select text for bold or italic."
      onChange={(text) => {
        latest.current.text = text;
        clearTimeout(timer.current);
        timer.current = setTimeout(send, 1200);
      }}
    />
  );
}

function PlanTick({ t, sync, live, onEdit }: { t: StandardTrade; sync: TradeSync; live: boolean; onEdit: (t: StandardTrade, changes: Record<string, TradeFieldValue>) => void }) {
  const [note, setNote] = useState<string | null>(null);
  const on = t.optional.trading_plan === 'Yes';
  const toggle = async () => {
    try {
      if (live && t.source.kind === 'notion' && !(await sync.columns(t)).trading_plan) {
        setNote('Adding a Trading plan column in Notion…');
        await sync.addColumn(t.source.datasetId, 'trading_plan', await ensureColumn('/api/notion', t.source.datasetId, 'Trading plan', 'checkbox'), 'Trading plan');
      }
      setNote(null);
      onEdit(t, { trading_plan: on ? null : 'Yes' });
    } catch (e) {
      setNote(plainError(e, "Couldn't add the Trading plan column."));
    }
  };
  return (
    <div className="plan-tick">
      <button className={`btn btn--sm btn--pill ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => void toggle()} title="Collect your best examples of each setup on the Trading plan page">
        {on ? '★ In trading plan' : '☆ Add to trading plan'}
      </button>
      {on && (
        <a className="link small" href={`#/plan`}>
          View plan
        </a>
      )}
      {note && <span className="small muted">{note}</span>}
    </div>
  );
}

/** Deletes a trade: its Notion page goes to Notion's trash (restorable there for 30 days), then it leaves Tradelens. */
export function DeleteTrade({ t, sync, live, onDeleted }: { t: StandardTrade; sync: TradeSync; live: boolean; onDeleted: () => void }) {
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const remove = async () => {
    if (!window.confirm(`Delete ${t.currency_pair} · ${t.setup} (${fmtDate(t.trade_date)})? It moves to Notion's trash, where you can restore it for 30 days.`)) return;
    setState({ busy: true });
    try {
      if (live && t.source.kind === 'notion') await trashPage('/api/notion', t.source.datasetId, t.source.recordId);
      await sync.remove(t);
      onDeleted();
    } catch (e) {
      setState({ error: plainError(e, "Couldn't delete the trade.") });
    }
  };
  return (
    <div className="plan-tick">
      <button className="btn btn--ghost btn--sm journal__delete" onClick={() => void remove()} disabled={state.busy}>
        {state.busy ? 'Deleting…' : 'Delete trade'}
      </button>
      {state.error && <span className="small num-loss">{state.error}</span>}
    </div>
  );
}

/** Detail fields, minus what the row, tags and assessment already show. */
export const detailFields = (trades: StandardTrade[], scope?: ProjectScope) =>
  TRADE_FIELDS.filter(
    (f) =>
      !f.required &&
      ![
        'trade_notes', 'trading_plan', 'lessons', 'strategy', 'entry_price', 'exit_price', 'profit_loss_amount', 'management_style', ...TAG_FIELDS, 'behaviour_tags', 'technical_tags', 'positive_tags', 'negative_tags', 'psychology_tags', 'tags',
        'technical_review_tags', 'psychology_review_tags', 'during_psychology_tags', 'management_tags', 'additional_tags', 'screenshots', 'review_rating', 'lesson', 'observations', 'review_status', 'trade_status', 'missed_reason', 'trade_location', 'trade_source',
      ].includes(f.key) &&
      // A project's tests: only the details its tests use (no account, no "—" rows for live-only fields).
      !(scope && (f.key === 'account' || f.key === 'trade_source' || !trades.some((t) => t.optional[f.key] !== undefined && t.optional[f.key] !== null && t.optional[f.key] !== ''))),
  );

/** A trade's page: photos, notes, details, tags and assessment. Shown under its journal row, or in a window over any page. */
export function TradeDetail({
  t, live, sync, editing, scope, trades, moments, momentList = [], reload, fields, onPopOut, pages, connector, onNext, onPrev, everyTrade, page,
}: {
  /** The pop-out: one page like Notion's (details as a list, then charts, notes and tags), no steps. */
  page?: boolean;
  /** In the review backlog: the trade before this one. */
  onPrev?: () => void;
  connector?: DataSourceConnector;
  /** Every trade, tests included: shows which tests already hold this one. */
  everyTrade?: StandardTrade[];
  /** In the review backlog: go to the next trade to review. */
  onNext?: () => void;
  /** Synced pages: lets the trade be added to Knowledge topics. */
  pages?: PageStore;
  t: StandardTrade;
  live: boolean;
  sync: TradeSync;
  editing: TradeEditing;
  scope?: ProjectScope;
  trades: StandardTrade[];
  moments?: { repo: LocalStorageRows<Moment>; open: (m: Moment) => void };
  momentList?: Moment[];
  reload: () => void;
  fields: ReturnType<typeof detailFields>;
  /** Shown as a Pop out button; left out inside the window itself. */
  onPopOut?: () => void;
}) {
  const [edit, setEdit] = useState(false);
  const [shots, setShots] = useState(0);
  // Two steps, like the end-of-day review: details and charts, then tags.
  const [step, setStep] = useState(0);
  useEffect(() => setStep(0), [t.id]);
  const viewRef = useRef<HTMLDivElement>(null);
  // Changing step changes the page's height: bring the step bar back to where you read from, instead of leaving you mid-page.
  const goTo = (n: number) => {
    setStep(n);
    requestAnimationFrame(() => {
      const bar = viewRef.current?.querySelector('.week-steps');
      if (bar && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: 'start' });
    });
  };
  // Keys while reviewing: ← → trade, 1 / 2 step, T tags, ⌘↵ review complete and next. Never while typing or with a viewer open.
  const keys = useRef({ onNext, onPrev, goTo, done: () => {} });
  keys.current = {
    onNext,
    onPrev,
    goTo,
    done: () => {
      editing.onEdit(t, { review_status: REVIEW_STATUS.reviewed });
      onNext?.();
    },
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open]:not(.page-window)')) return;
      if (!viewRef.current?.isConnected) return;
      // With the pop-out open, only it answers keys (the row under it would move too).
      if (document.querySelector('.page-window') && !viewRef.current.closest('.page-window')) return;
      const k = keys.current;
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') return (e.preventDefault(), k.done());
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight' && k.onNext) return (e.preventDefault(), k.onNext());
      if (e.key === 'ArrowLeft' && k.onPrev) return (e.preventDefault(), k.onPrev());
      if (e.key === '1') k.goTo(0);
      if (e.key === '2' || e.key === 't' || e.key === 'T') k.goTo(1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const moreRef = useRef<HTMLDetailsElement>(null);
  // The ••• menu closes on a click outside it, on Escape, or once you pick something in it.
  useEffect(() => {
    const close = (e: Event) => {
      const m = moreRef.current;
      if (!m?.open) return;
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !m.contains(e.target as Node)) m.open = false;
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => (document.removeEventListener('pointerdown', close), document.removeEventListener('keydown', close));
  }, []);
  const canEdit = live || t.source.kind !== 'notion';
  const moment = moments && tradeMoment(t.source.recordId, momentList);
  const amount = amountOf(t);
  const sub = [t.setup, optionalText(t, 'timeframe'), optionalText(t, 'entry_type')].filter(Boolean).join(' · ');
  // The details as two short lists; the rest waits under "More details". Direction and setup are in the header.
  const row = (f: (typeof fields)[number]) => {
    const v = formatOptional(t.optional[f.key], f.key);
    return (
      <div key={f.key}>
        <dt>{f.label}</dt>
        <dd className={v ? '' : 'muted'}>{v ?? '—'}</dd>
      </div>
    );
  };
  const shown = fields.filter((f) => f.key !== 'direction');
  const group = (keys: string[]) => keys.flatMap((k) => shown.filter((f) => f.key === k));
  const tradeRows = group(TRADE_KEYS);
  const contextRows = group(CONTEXT_KEYS);
  const moreRows = shown.filter((f) => !TRADE_KEYS.includes(f.key) && !CONTEXT_KEYS.includes(f.key));
  const tags = tagsOf(t);
  const custom = !(connector && live && t.source.kind === 'notion');
  return (
    <div className="trade-view" ref={viewRef}>
      <header className="trade-view__head">
        <div className="trade-view__id">
          <span className="trade-view__meta">
            {fmtDate(t.trade_date)}
            {optionalText(t, 'date_closed') && ` · closed ${fmtDate(optionalText(t, 'date_closed')!)}`}
            {t.optional.account ? ` · ${formatOptional(t.optional.account, 'account')}` : ''}
          </span>
          <h2 className="trade-view__pair">
            {t.currency_pair}
            {t.optional.direction ? <span className="badge">{formatOptional(t.optional.direction, 'direction')}</span> : null}
            {!scope && <span className={`badge ${STATE_BADGE[reviewState(t)]}`}>{REVIEW_STATUS[reviewState(t)]}</span>}
          </h2>
          {sub && <span className="trade-view__sub">{sub}</span>}
        </div>
        <dl className="trade-view__stats">
          <div>
            <dt>Result</dt>
            <dd className={`num trade-view__r ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</dd>
          </div>
          <div>
            <dt>P/L</dt>
            <dd className={`num ${signTone(t.profit_loss_percentage)}`}>
              {fmtPct(t.profit_loss_percentage)}
              {amount !== null && ` · ${fmtAmount(amount)}`}
            </dd>
          </div>
          <div>
            <dt>Risk</dt>
            <dd className="num">{fmtRisk(t.risk_percentage)}</dd>
          </div>
        </dl>
        <div className="trade-view__actions">
          {canEdit && (
            <button type="button" className={`btn btn--sm ${edit ? 'is-on' : 'btn--ghost'}`} aria-pressed={edit} onClick={() => setEdit((e) => !e)}>
              {edit ? 'Done' : 'Edit'}
            </button>
          )}
          <details className="trade-view__more" ref={moreRef}>
            <summary className="btn btn--ghost btn--sm" aria-label="More actions">
              •••
            </summary>
            <div className="trade-view__menu" onClick={(e) => (e.target as HTMLElement).closest('button, a') && moreRef.current && (moreRef.current.open = false)}>
              {onPopOut && (
                <button type="button" className="btn btn--ghost btn--sm" onClick={onPopOut} title="Open this trade in a window you can move and resize">
                  <Icon name="external" size={12} /> Pop out
                </button>
              )}
              {t.source.recordUrl && (
                <a className="btn btn--ghost btn--sm" href={t.source.recordUrl} target="_blank" rel="noreferrer">
                  <Icon name="external" size={12} /> Open in Notion
                </a>
              )}
              {moment && (
                <button className="btn btn--ghost btn--sm" onClick={() => moments!.open(moment)}>
                  Open its Moment · logged {momentTime(moment) ? `at ${momentTime(moment)}` : momentDay(moment)}
                </button>
              )}
              {!scope && <PlanTick t={t} sync={sync} live={live} onEdit={editing.onEdit} />}
              {pages && <TradeTopics store={pages} tradeId={t.id} />}
              <DeleteTrade t={t} sync={sync} live={live} onDeleted={reload} />
            </div>
          </details>
          {onNext && !page && (
            <button type="button" className="btn btn--primary btn--sm" onClick={onNext}>
              Next trade <Icon name="chevronRight" size={12} />
            </button>
          )}
        </div>
      </header>
      {page && (
        <div className="trade-view__body">
          {edit ? (
            <EditDetails t={t} trades={trades} editing={editing} onDone={() => setEdit(false)} />
          ) : (
            <dl className="trade-view__props">
              <div>
                <dt>Setup</dt>
                <dd>{t.setup || <span className="muted">—</span>}</dd>
              </div>
              {t.optional.direction ? (
                <div>
                  <dt>Direction</dt>
                  <dd>{formatOptional(t.optional.direction, 'direction')}</dd>
                </div>
              ) : null}
              {[...tradeRows, ...contextRows].map(row)}
              {custom &&
                Object.entries(tags.custom).map(([label, values]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{values.join(', ')}</dd>
                  </div>
                ))}
              {moreRows.map(row)}
            </dl>
          )}
          <section>
            <h3 className="trade-view__label">Charts</h3>
            <TradeImages key={`${String(t.optional.screenshots)}${shots}`} trade={t} live={live} />
            {canEdit && <AddPhotos trade={t} live={live} paste={edit} onEdit={editing.onEdit} onAdded={() => setShots((n) => n + 1)} />}
          </section>
          <section className="trade-view__notes">
            <h3 className="trade-view__label">Notes &amp; lessons</h3>
            <TradeNotes t={t} sync={sync} onEdit={editing.onEdit} />
            <LessonChip t={t} all={trades ?? []} onEdit={editing.onEdit} />
            {!scope && connector && <Categories t={t} sync={sync} connector={connector} editing={editing} live={live} />}
            {!scope && connector && live && (
              <div className="trade-view__test">
                <AddToTest t={t} sync={sync} connector={connector} all={everyTrade} onAdded={reload} />
              </div>
            )}
          </section>
          <section className="journal-assess">
            <h3 className="trade-view__label">Tags</h3>
            <TradeAssessment t={t} {...editing} tidy history={trades} />
          </section>
        </div>
      )}
      {!page && (
        <>
      <StepBar
        label="Trade steps"
        steps={[
          { label: 'Trade details & screenshots', done: Array.isArray(t.optional.screenshots) && t.optional.screenshots.length > 0 },
          { label: 'Tags', done: reviewState(t) !== 'pending' },
        ]}
        active={step}
        onPick={goTo}
      />
      <div className="trade-view__body">
        {step === 0 && (
          <>
        <section>
          <h3 className="trade-view__label">Charts</h3>
          {/* Keyed by its photos so one just added shows at once. */}
          <TradeImages key={`${String(t.optional.screenshots)}${shots}`} trade={t} live={live} />
          {canEdit && <AddPhotos trade={t} live={live} paste={edit} onEdit={editing.onEdit} onAdded={() => setShots((n) => n + 1)} />}
        </section>
        <section>
          {edit ? (
            <EditDetails t={t} trades={trades} editing={editing} onDone={() => setEdit(false)} />
          ) : (
            <div className="trade-view__cols">
              <div>
                <h3 className="trade-view__label">The trade</h3>
                <dl className="trade-view__list">
                  <div>
                    <dt>Setup</dt>
                    <dd>{t.setup || <span className="muted">—</span>}</dd>
                  </div>
                  {tradeRows.map(row)}
                </dl>
              </div>
              {(contextRows.length > 0 || (custom && Object.keys(tags.custom).length > 0)) && (
                <div>
                  <h3 className="trade-view__label">Context</h3>
                  <dl className="trade-view__list">
                    {contextRows.map(row)}
                    {custom &&
                      Object.entries(tags.custom).map(([label, values]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{values.join(', ')}</dd>
                        </div>
                      ))}
                  </dl>
                </div>
              )}
              {moreRows.length > 0 && (
                <div>
                  <h3 className="trade-view__label">More details</h3>
                  <dl className="trade-view__list">{moreRows.map(row)}</dl>
                </div>
              )}
            </div>
          )}
        </section>
        <section className="trade-view__notes">
          <h3 className="trade-view__label">Notes &amp; lessons</h3>
          <TradeNotes t={t} sync={sync} onEdit={editing.onEdit} />
          <LessonChip t={t} all={trades ?? []} onEdit={editing.onEdit} />
          {!scope && connector && <Categories t={t} sync={sync} connector={connector} editing={editing} live={live} />}
          {!scope && connector && live && (
            <div className="trade-view__test">
              <AddToTest t={t} sync={sync} connector={connector} all={everyTrade} onAdded={reload} />
            </div>
          )}
        </section>
          </>
        )}
        {step === 1 && (
          // The charts stay beside the tags, so you tag from what you can see.
          <div className="trade-view__tagging">
            <section className="trade-view__charts">
              <TradeImages key={`${String(t.optional.screenshots)}${shots}`} trade={t} live={live} />
            </section>
            <section className="journal-assess">
              <TradeAssessment t={t} {...editing} tidy history={trades} />
            </section>
          </div>
        )}
        <div className="week-next">
          {step > 0 && (
            <button type="button" className="btn btn--ghost" onClick={() => goTo(0)}>
              Back
            </button>
          )}
          <span className="small muted trade-view__keys">← → trade · 1 2 steps · ⌘↵ reviewed &amp; next</span>
          {step === 0 ? (
            <button type="button" className="btn btn--primary" onClick={() => goTo(1)}>
              Next: Tags
            </button>
          ) : (
            onNext && (
              <button type="button" className="btn btn--primary" onClick={onNext}>
                Next trade <Icon name="chevronRight" size={12} />
              </button>
            )
          )}
        </div>
      </div>
        </>
      )}
    </div>
  );
}

export function JournalPage({
  trades: repo,
  sync,
  connector,
  live,
  moments,
  scope,
  pages,
}: {
  pages?: PageStore;
  trades: TradeRepository;
  /** Inside a Lab project: only its trades, without the Journal header. */
  scope?: ProjectScope;
  sync: TradeSync;
  connector: DataSourceConnector;
  live: boolean;
  moments?: { repo: LocalStorageRows<Moment>; open: (m: Moment) => void };
}) {
  const [momentList, setMomentList] = useState<Moment[]>([]);
  useEffect(() => void moments?.repo.list().then(setMomentList), [moments?.repo]);
  const [trades, setTrades] = useState<StandardTrade[] | null>(null);
  // ?trade=<id> (from a Trading plan) opens that trade; it isn't a filter.
  const [{ trade: openId, ...firstFilters }] = useState(() => parseJournalQuery(location.hash));
  const [filters, setFiltersState] = useState<Filters>(firstFilters);
  // Keep the filters in the URL so any page can link to "these trades", without a hashchange re-render.
  const setFilters = (f: Filters) => {
    setFiltersState(f);
    history.replaceState(null, '', journalLink(f, scope?.journal));
  };
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'trade_date', dir: -1 });
  const [expanded, setExpanded] = useState<string | null>(openId ?? null);
  // Arriving from the year review's Fix: open the first trade as a page, and › steps through the rest.
  const [popped, setPopped] = useState<string | null>(firstFilters.ids ? (openId ?? null) : null);
  const navIds = useRef<string[]>([]);
  const [slide, setSlide] = useState(0); // which way the pop-out last moved, for its slide-in
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const pick = (id: string) => setPicked((p) => (p.has(id) ? (p.delete(id), new Set(p)) : new Set(p.add(id))));
  // Fewer columns: date, pair, setup, result and review; remembered in this browser.
  const [compact, setCompact] = useState(() => {
    try {
      return localStorage.getItem('taurus.journalCompact') === '1';
    } catch {
      return false;
    }
  });
  const toggleCompact = () =>
    setCompact((c) => {
      try {
        localStorage.setItem('taurus.journalCompact', c ? '0' : '1');
      } catch {
        // Private window: not remembered.
      }
      return !c;
    });

  const [openTrades, setOpenTrades] = useState<StandardTrade[]>([]);
  const [closing, setClosing] = useState<StandardTrade | null>(null);
  const allOpen = useRef<StandardTrade[]>([]);
  const reload = useCallback(
    () =>
      void repo.list().then((l) => {
        allOpen.current = l;
        const mine = scope ? l.filter((t) => t.source.datasetId === scope.datasetId) : l;
        setTrades(scope ? mine.filter((t) => tradeStatus(t) !== 'open') : takenOnly(l));
        setOpenTrades((scope ? openOnly(mine) : liveOpen(openOnly(mine))).sort((a, b) => a.trade_date.localeCompare(b.trade_date)));
      }),
    [repo, scope?.datasetId],
  );
  useEffect(reload, [reload]);
  useEffect(() => {
    if (openId && trades) document.querySelector(`[data-flip="${CSS.escape(openId)}"]`)?.scrollIntoView({ block: 'center' });
  }, [openId, !!trades]); // eslint-disable-line react-hooks/exhaustive-deps
  const editing = useTradeEditing(trades, setTrades, { sync, connector, live });

  const hasManagement = useMemo(() => (trades ?? []).some((t) => optionalText(t, 'management_style')), [trades]);

  const visible = useMemo(() => {
    return filterTrades(trades ?? [], filters)
      .sort((a, b) => {
        const av = a[sort.key];
        const bv = b[sort.key];
        const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
        return cmp * sort.dir || a.id.localeCompare(b.id);
      });
  }, [trades, filters, sort]);

  const s = useMemo(() => summarise(visible), [visible]);
  const filtered = Object.values(filters.dims).some(Boolean) || Object.entries(filters).some(([k, v]) => k !== 'dims' && v);
  // Rows in pages of 100: a 1,000-row table froze the page for seconds on every sort.
  const [shown, setShown] = useState(PAGE);
  const openAt = expanded ? visible.findIndex((t) => t.id === expanded) : -1;
  const page = visible.slice(0, Math.max(shown, openAt + 1));
  const rowsRef = useRef<HTMLTableSectionElement>(null);
  // Where the row sat on screen when it opened: closing puts it back there, however far you scrolled inside it.
  const openedAt = useRef(0);
  const toggle = (row: Element, id: string, open: boolean) => {
    if (!open) {
      openedAt.current = row.getBoundingClientRect().top;
      return keepPlace(row, () => setExpanded(id));
    }
    const top = openedAt.current;
    setExpanded(null);
    requestAnimationFrame(() => row.isConnected && scrollBy(0, row.getBoundingClientRect().top - top));
  };
  useFlip(rowsRef, useMemo(() => page.map((t) => t.id).join(), [page]));

  const header = (key: SortKey, label: string, cls = '') => (
    <th className={`num ${cls}`}>
      <button className="sort-btn" onClick={() => setSort((cur) => ({ key, dir: cur.key === key ? (cur.dir === 1 ? -1 : 1) : -1 }))}>
        {label}
        {sort.key === key && <Icon name="chevronDown" size={12} className={sort.dir === 1 ? 'flip' : ''} />}
      </button>
    </th>
  );

  if (trades === null) return null;

  if (trades.length === 0 && openTrades.length === 0) {
    return (
      <div className="journal">
        {!scope && <JournalHead count={0} />}
        <div className="panel empty-state">
          <span className="empty-state__icon">
            <Icon name="book" size={20} />
          </span>
          <h2 className="step-title">No trades yet</h2>
          <p className="step-sub">Import a trade journal from Notion and your trades will appear here.</p>
          <a className="btn btn--primary" href="#/settings">
            Import trades <Icon name="arrowRight" />
          </a>
        </div>
      </div>
    );
  }

  const optionalKeys = detailFields(trades, scope);
  const hasAmount = trades.some((t) => amountOf(t) !== null);
  // Newest first: the trade you remember best is the quickest to assess.
  const backlog = trades.filter((t) => reviewState(t) === 'pending').sort((a, b) => b.trade_date.localeCompare(a.trade_date));
  const reviewNext = (t: StandardTrade) => {
    if (!visible.includes(t)) setFilters({ dims: {}, review: 'pending' });
    setExpanded(t.id);
    requestAnimationFrame(() => document.querySelector(`[data-flip="${CSS.escape(t.id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };

  // Working through the backlog: the trade after this one (assessed or not), so a half-done one doesn't block the rest.
  const nextAfter = (t: StandardTrade, d = 1) => {
    const i = backlog.findIndex((x) => x.id === t.id);
    const next = backlog.length > 1 && i >= 0 ? backlog[(i + d + backlog.length) % backlog.length] : null;
    return next ? () => reviewNext(next) : undefined;
  };

  return (
    <div className="journal">
      {!scope && <JournalHead count={trades.length} />}

      {openTrades.length > 0 && (
        <section className="panel" id="open-trades">
          <header className="panel__head">
            <div>
              <h2 className="section-title">Open trades</h2>
              <p className="section-sub">Logged without a result. Close each one when you exit; it then counts in your stats and is ready to assess.</p>
            </div>
          </header>
          <ul className="list">
            {openTrades.map((t) => (
              <li key={t.id} className="list__item">
                <div className="list__main">
                  <span className="strong">
                    {t.currency_pair} · {t.setup}
                  </span>
                  <span className="list__sub">
                    Opened {fmtDate(t.trade_date)} · risk {fmtRisk(t.risk_percentage)}
                    {t.optional.direction ? ` · ${formatOptional(t.optional.direction, 'direction')}` : ''}
                    {t.optional.entry_price != null ? ` · entry ${t.optional.entry_price}` : ''}
                    {t.optional.stop_loss_pips != null ? ` · SL ${t.optional.stop_loss_pips} pips` : ''}
                  </span>
                </div>
                <button className="btn btn--sm btn--primary" onClick={() => setClosing(t)}>
                  Close trade
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!scope && backlog.length === 0 && trades.length > 0 && (
        <p className="notice backlog__done">
          <Icon name="check" size={14} /> All caught up: every trade is reviewed.
        </p>
      )}
      {!scope && <FollowUpCharts trades={trades} live={live} onEdit={editing.onEdit} onOpen={(t) => setPopped(t.id)} />}
      {backlog.length > 0 && !scope && (
        <section className="panel backlog">
          <div>
            <h2 className="section-title">
              {backlog.length} trade{backlog.length === 1 ? '' : 's'} to review
            </h2>
            <span className="review-progress__bar backlog__bar" aria-hidden="true">
              <span className="review-progress__reviewed" style={{ width: `${((trades.length - backlog.length) / trades.length) * 100}%` }} />
            </span>
            <p className="section-sub">Assess each while you still remember it; reviewed trades feed your weekly review.</p>
          </div>
          <div className="backlog__actions">
            {filters.review !== 'pending' && (
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => setFilters({ ...filters, review: 'pending' })}>
                Show only these
              </button>
            )}
            <button type="button" className="btn btn--sm btn--primary" onClick={() => reviewNext(backlog[0])}>
              Review next: {backlog[0].currency_pair}, {fmtDate(backlog[0].trade_date)}
            </button>
          </div>
        </section>
      )}
      <CloseTradeDialog trade={closing} copies={closing ? projectCopies(closing, openOnly(allOpen.current)) : []} sync={sync} connector={connector} onClose={() => setClosing(null)} onClosed={reload} />

      <div className="metrics metrics--5">
        <Stat label="Net R" value={fmtR(s.netR)} tone={s.netR > 0 ? 'positive' : s.netR < 0 ? 'negative' : undefined} foot={`Avg ${fmtR(s.avgR)} per trade`} />
        <Stat
          label="Net P/L"
          value={fmtPct(s.netPl)}
          tone={s.netPl > 0 ? 'positive' : s.netPl < 0 ? 'negative' : undefined}
          foot={s.netAmount !== null ? `${fmtAmount(s.netAmount)} · avg risk ${fmtRisk(s.avgRisk)}` : `Avg risk ${fmtRisk(s.avgRisk)}`}
        />
        <Stat
          label="Win rate"
          value={s.winRate === null ? '—' : `${(s.winRate * 100).toFixed(1)}%`}
          foot={
            <>
              Breakevens excluded
              {s.winRate !== null && (
                <div className="meter meter--split" aria-hidden="true">
                  <span style={{ width: `${s.winRate * 100}%` }} />
                </div>
              )}
            </>
          }
        />
        <Stat
          label="Profit factor"
          value={s.profitFactor === null ? '—' : s.profitFactor.toFixed(2)}
          foot={`Avg win ${fmtR(s.avgWinR)} · loss ${fmtR(s.avgLossR)}`}
        />
        <Stat label={filtered ? 'Trades (filtered)' : 'Trades'} value={s.count} foot={`${s.wins}W · ${s.losses}L · ${s.breakeven} BE`} />
      </div>

      <section className="panel">
        <header className="panel__head panel__head--wrap">
          {filters.ids ? (
            <span className="small">
              <b>{visible.length} trades to fix</b> from the year review ·{' '}
              <button className="link small" onClick={() => setFilters({ ...filters, ids: undefined })}>
                Show all trades
              </button>
            </span>
          ) : (
            <TradeFilters trades={trades} filters={filters} onChange={setFilters} review={!scope} />
          )}
          <span className="panel__aside muted">
            {visible.length} of {trades.length}
            {filtered && (
              <>
                {' · '}
                <a className="link" href={journalLink({ dims: filters.dims, from: filters.from, to: filters.to }, scope?.performance ?? '#/performance')}>
                  Analyse these trades
                </a>
              </>
            )}
          </span>
        </header>
        <div className="journal-tools">
          {!scope && (
            <button type="button" className={`btn btn--xs ${filters.review === 'pending' ? 'is-on' : 'btn--ghost'}`} aria-pressed={filters.review === 'pending'} onClick={() => setFilters({ ...filters, review: filters.review === 'pending' ? undefined : 'pending' })}>
              Needs review
            </button>
          )}
          <button type="button" className={`btn btn--xs ${compact ? 'is-on' : 'btn--ghost'}`} aria-pressed={compact} onClick={toggleCompact}>
            Compact
          </button>
          <JournalViews filters={filters} filtered={filtered} onPick={setFilters} />
        </div>
        {picked.size > 0 && (
          <BulkBar
            picked={visible.filter((t) => picked.has(t.id))}
            all={allOpen.current}
            sync={sync}
            connector={connector}
            editing={editing}
            live={live}
            onDone={reload}
            onClear={() => setPicked(new Set())}
          />
        )}

        <div className="table-wrap">
          <table className={`preview-table journal-table ${compact ? 'journal-table--compact' : ''}`}>
            <thead>
              <tr>
                <th className="jt-pick">
                  <input
                    type="checkbox"
                    aria-label="Select every trade shown"
                    checked={page.length > 0 && page.every((t) => picked.has(t.id))}
                    onChange={(e) => setPicked(e.target.checked ? new Set(page.map((t) => t.id)) : new Set())}
                  />
                </th>
                <th>
                  <button
                    className="sort-btn"
                    onClick={() => setSort((cur) => ({ key: 'trade_date', dir: cur.key === 'trade_date' ? (cur.dir === 1 ? -1 : 1) : -1 }))}
                  >
                    Date
                    {sort.key === 'trade_date' && <Icon name="chevronDown" size={12} className={sort.dir === 1 ? 'flip' : ''} />}
                  </button>
                </th>
                <th>Pair</th>
                <th className="jt-opt">Side</th>
                <th>Setup</th>
                {hasManagement && <th className="jt-opt">Management</th>}
                <th className="jt-opt">Session</th>
                {header('risk_percentage', 'Risk', 'jt-opt')}
                {header('result_r', 'Result')}
                {header('profit_loss_percentage', 'P/L %', 'jt-opt')}
                {hasAmount && <th className="num jt-opt">P/L</th>}
                <th className="jt-opt">Outcome</th>
                <th className="journal-table__end">{scope ? '' : 'Review'}</th>
              </tr>
            </thead>
            <tbody ref={rowsRef}>
              {page.map((t) => {
                const open = expanded === t.id;
                const outcome = outcomeOf(t);
                const direction = optionalText(t, 'direction');
                return (
                  <Fragment key={t.id}>
                    <tr data-flip={t.id} className={`row ${open ? 'is-open' : ''}`} onClick={(e) => toggle(e.currentTarget, t.id, open)}>
                      <td className="jt-pick" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" aria-label={`Select ${t.currency_pair} ${fmtDate(t.trade_date)}`} checked={picked.has(t.id)} onChange={() => pick(t.id)} />
                      </td>
                      <td className="jt-date">{fmtDate(t.trade_date)}</td>
                      <td className="strong jt-pair">{t.currency_pair}</td>
                      <td className="jt-opt">{direction ? <span className={`side side--${direction}`}>{direction === 'long' ? 'Long' : direction === 'short' ? 'Short' : direction}</span> : <span className="muted">—</span>}</td>
                      <td className="jt-setup">{t.setup}</td>
                      {hasManagement && <td className="jt-opt">{optionalText(t, 'management_style') ?? <span className="muted">—</span>}</td>}
                      <td className="jt-opt">{optionalText(t, 'trading_session') ?? <span className="muted">—</span>}</td>
                      <td className="num jt-opt">{fmtRisk(t.risk_percentage)}</td>
                      <td className={`num jt-r ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</td>
                      <td className={`num jt-pl jt-opt ${signTone(t.profit_loss_percentage)}`}>{fmtPct(t.profit_loss_percentage)}</td>
                      {hasAmount && <td className={`num jt-opt ${signTone(amountOf(t))}`}>{fmtAmount(amountOf(t))}</td>}
                      <td className="jt-out jt-opt">
                        <Badge tone={OUTCOME_TONE[outcome]}>{OUTCOME_LABEL[outcome]}</Badge>
                      </td>
                      <td className="journal-table__end">
                        {/* Two states only: amber until assessed, green once reviewed. */}
                        {!scope && <span role="img" className={`review-dot review-dot--${reviewState(t)}`} title={reviewState(t) === 'reviewed' ? 'Reviewed' : 'Pending review'} aria-label={reviewState(t) === 'reviewed' ? 'Reviewed' : 'Pending review'} />}
                        <button
                          className="icon-btn"
                          aria-expanded={open}
                          aria-label="Show and assess this trade"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggle(e.currentTarget.closest('tr')!, t.id, open);
                          }}
                        >
                          <Icon name={open ? 'chevronDown' : 'chevronRight'} />
                        </button>
                      </td>
                    </tr>
                    {open && (
                      <tr className="detail-row">
                        <td colSpan={11 + Number(hasAmount) + Number(hasManagement)}>
                          <TradeDetail t={t} live={live} sync={sync} editing={editing} scope={scope} trades={trades} moments={moments} momentList={momentList} reload={reload} fields={optionalKeys} onPopOut={() => setPopped(t.id)} pages={pages} connector={connector} onNext={nextAfter(t)} onPrev={nextAfter(t, -1)} everyTrade={allOpen.current} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {visible.length === 0 && <p className="empty">No trades match these filters.</p>}
        {page.length < visible.length && (
          <div className="journal-more">
            <span className="muted small">Showing {page.length} of {visible.length}</span>
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setShown(page.length + PAGE)}>
              Show {Math.min(PAGE, visible.length - page.length)} more
            </button>
          </div>
        )}
      </section>

      {(() => {
        const p = popped && trades.find((x) => x.id === popped);
        // Flick through the journal as filtered, oldest first, like a carousel.
        // The order is kept while the window is open: reviewing a trade under "Needs review" mustn't drop it (and the arrows) out.
        if (p && !navIds.current.includes(p.id)) navIds.current = [...visible].sort((a, b) => a.trade_date.localeCompare(b.trade_date) || a.id.localeCompare(b.id)).map((x) => x.id);
        const byId = new Map(trades.map((x) => [x.id, x]));
        const order = navIds.current.flatMap((id) => byId.get(id) ?? []);
        const i = p ? order.findIndex((x) => x.id === p.id) : -1;
        const go = (d: number) => {
          const n = order[i + d];
          return n ? () => (setSlide(d), setPopped(n.id)) : undefined;
        };
        const prev = go(-1);
        const next = go(1);
        return (
          p && (
            <PageWindow
              open
              title={`${p.currency_pair} · ${p.setup} · ${fmtDate(p.trade_date)}`}
              onClose={() => ((navIds.current = []), setPopped(null))}
              tools={
                i >= 0 && (
                  <span className="trade-page__nav">
                    <button type="button" className="icon-btn" aria-label="Trade before" disabled={!prev} onClick={prev}>
                      <Icon name="chevronRight" size={14} className="flip-x" />
                    </button>
                    <span className="small muted num">
                      {i + 1} / {order.length}
                    </span>
                    <button type="button" className="icon-btn" aria-label="Trade after" disabled={!next} onClick={next}>
                      <Icon name="chevronRight" size={14} />
                    </button>
                  </span>
                )
              }
            >
              <div key={p.id} className={`moment-page trade-page ${slide > 0 ? 'is-from-right' : slide < 0 ? 'is-from-left' : ''}`}>
                <TradeDetail page t={p} live={live} sync={sync} editing={editing} scope={scope} trades={trades} moments={moments} momentList={momentList} reload={reload} fields={optionalKeys} pages={pages} connector={connector} everyTrade={allOpen.current} onNext={next} onPrev={prev} />
              </div>
            </PageWindow>
          )
        );
      })()}
    </div>
  );
}

const PAGE = 100;

export const JOURNAL_TABS = [
  { key: 'taken', label: 'Taken', href: '#/journal' },
  { key: 'missed', label: 'Missed', href: '#/missed' },
];

function JournalHead({ count, actions }: { count: number; actions?: React.ReactNode }) {
  return <PageHeader title="Journal" meta={count > 0 ? count : undefined} description="Every trade you've taken, standardised from your Notion journal." actions={actions} tabs={JOURNAL_TABS} activeTab="taken" />;
}
