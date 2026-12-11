import type { LocalStorageRows } from '../../domain/centre/playbook';
import { momentDay, momentTime, tradeMoment, type Moment } from '../../domain/moments/moments';
import { anyOf, applyFilter, FILTER_SEP } from '../../domain/analytics/analytics';
import { DIMENSIONS, getDimension } from '../../domain/analytics/dimensions';
import { journalLink, parseJournalQuery, type JournalQuery } from '../../domain/journal/journalQuery';
import { REVIEW_STATUS, reviewState, type ReviewState } from '../../domain/review/tradeReview';
import { TradeImages } from './TradeImages';
import { plainError } from '../../domain/plainError';
import { ensureColumn, trashPage } from '../../sources/http/reviewPublisher';
import { TradeAssessment } from '../review/RatingReview';
import { useTradeEditing } from '../review/useTradeEditing';
import type { DataSourceConnector } from '../../domain/source/types';
import type { TradeSync } from '../../domain/trades/writeback';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPlace, useFlip } from '../../ui/motion';
import { TRADE_FIELDS } from '../../domain/fields/registry';
import { TAG_FIELDS, tagGroup, tagGroups, tagsOf, toneOf } from '../../domain/tags/tags';
import type { TradeRepository } from '../../domain/trades/repository';
import { openOnly, takenOnly } from '../../domain/trades/status';
import { CloseTradeDialog } from './CloseTradeDialog';
import { amountOf, outcomeOf, summarise, type Outcome } from '../../domain/trades/summary';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import { PageHeader } from '../../ui/PageHeader';
import { Badge, fmtAmount, fmtDate, fmtPct, fmtR, fmtRisk, Icon, signTone, Stat } from '../../ui/primitives';

type SortKey = 'trade_date' | 'result_r' | 'profit_loss_percentage' | 'risk_percentage';
type Filters = JournalQuery;
const NO_FILTERS: Filters = { dims: {} };
const TOP_FILTERS = ['outcome', 'review', 'dataset', 'tag'];
type TopFilter = 'outcome' | 'review' | 'dataset' | 'tag';
const listOf = (v?: string) => (v ? v.split(FILTER_SEP).filter(Boolean) : []);
const STATE_BADGE: Record<ReviewState, string> = { pending: 'badge--warning', ready: 'badge--info', reviewed: 'badge--positive' };
const REVIEW_LABEL: Record<ReviewState, string> = { pending: 'Pending', ready: 'Ready', reviewed: 'Reviewed' };
const TAG_SEP = '\u0001';

const OUTCOME_LABEL: Record<Outcome, string> = { win: 'Win', loss: 'Loss', breakeven: 'BE' };
const OUTCOME_TONE = { win: 'positive', loss: 'negative', breakeven: 'neutral' } as const;

/** A trade can be on several accounts (copy trading); filter and list each one. */
const accountsOf = getDimension('account').values;

const optionalText = (t: StandardTrade, key: string) => {
  const v = t.optional[key];
  return typeof v === 'string' ? v : null;
};


const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort();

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

/** Shown as columns in the row; repeated in the detail only on phones, where those columns are hidden. */
const ROW_FIELDS = ['direction', 'trading_session'];

/** Tags the assessment doesn't edit: the general tags column and custom tag columns. */
/** Ticks the trade as a model example for its setup's trading plan, adding a "Trading plan" checkbox column to the journal the first time. */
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

function TradeTags({ trade }: { trade: StandardTrade }) {
  const tags = tagsOf(trade);
  const groups: { label: string; kind: 'other' | 'custom'; values: string[] }[] = [
    { label: 'Other tags', kind: 'other' as const, values: tags.other },
    ...Object.entries(tags.custom).map(([label, values]) => ({ label, kind: 'custom' as const, values })),
  ].filter((g) => g.values.length);
  if (!groups.length) return null;
  return (
    <div className="trade-tags">
      {groups.map((g) => (
        <div key={g.label} className="trade-tags__group">
          <span className="eyebrow">{g.label}</span>
          <span className="trade-tags__chips">
            {g.values.map((v) => {
              const tone = toneOf(g.kind, v);
              return (
                <span key={v} className={`tag tag--${tone === 'good' ? 'gain' : tone === 'bad' ? 'loss' : 'neutral'}`}>
                  {v}
                </span>
              );
            })}
          </span>
        </div>
      ))}
    </div>
  );
}

export function JournalPage({
  trades: repo,
  sync,
  connector,
  live,
  moments,
}: {
  trades: TradeRepository;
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
    history.replaceState(null, '', journalLink(f));
  };
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'trade_date', dir: -1 });
  const [expanded, setExpanded] = useState<string | null>(openId ?? null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [openTrades, setOpenTrades] = useState<StandardTrade[]>([]);
  const [closing, setClosing] = useState<StandardTrade | null>(null);
  const reload = useCallback(
    () =>
      void repo.list().then((l) => {
        setTrades(takenOnly(l));
        setOpenTrades(openOnly(l).sort((a, b) => a.trade_date.localeCompare(b.trade_date)));
      }),
    [repo],
  );
  useEffect(reload, [reload]);
  useEffect(() => {
    if (openId && trades) document.querySelector(`[data-flip="${CSS.escape(openId)}"]`)?.scrollIntoView({ block: 'center' });
  }, [openId, !!trades]); // eslint-disable-line react-hooks/exhaustive-deps
  const editing = useTradeEditing(trades, setTrades, { sync, connector, live });

  const options = useMemo(() => {
    const all = trades ?? [];
    return {
      pairs: uniq(all.map((t) => t.currency_pair)),
      setups: uniq(all.map((t) => t.setup)),
      managements: uniq(all.map((t) => optionalText(t, 'management_style'))),
      accounts: uniq(all.flatMap(accountsOf)),
      datasets: [...new Map(all.map((t) => [t.source.datasetId, t.source])).values()],
      tags: tagGroups(all)
        .map((g) => ({ label: g.label, items: [...new Set(all.flatMap(g.values))].sort((a, b) => a.localeCompare(b)).map((tag) => ({ key: `${g.key}${TAG_SEP}${tag}`, label: tag })) }))
        .filter((g) => g.items.length),
    };
  }, [trades]);

  const visible = useMemo(() => {
    const f = filters;
    return applyFilter(trades ?? [], { dims: f.dims, from: f.from, to: f.to }, DIMENSIONS)
      .filter(
        (t) =>
          (!f.review || anyOf(f.review, [reviewState(t)])) &&
          (!f.outcome || anyOf(f.outcome, [outcomeOf(t)])) &&
          (!f.dataset || anyOf(f.dataset, [t.source.datasetId])) &&
          (!f.tag || listOf(f.tag).some((x) => tagGroup(x.split(TAG_SEP)[0]).values(t).includes(x.split(TAG_SEP)[1]))),
      )
      .sort((a, b) => {
        const av = a[sort.key];
        const bv = b[sort.key];
        const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
        return cmp * sort.dir || a.id.localeCompare(b.id);
      });
  }, [trades, filters, sort]);

  const s = useMemo(() => summarise(visible), [visible]);
  const filtered = Object.values(filters.dims).some(Boolean) || Object.entries(filters).some(([k, v]) => k !== 'dims' && v);
  // The filter panel: each group is a row of outline buttons, and you can pick several in a group (any of them matches).
  type Group = { key: string; label: string; options: string[]; labels?: Record<string, string> };
  const groups: Group[] = [
    { key: 'currency_pair', label: 'Pair', options: options.pairs },
    { key: 'setup', label: 'Setup', options: options.setups },
    { key: 'management_style', label: 'Management', options: options.managements },
    { key: 'account', label: 'Account', options: options.accounts },
    { key: 'outcome', label: 'Outcome', options: ['win', 'loss', 'breakeven'], labels: OUTCOME_LABEL },
    { key: 'review', label: 'Review', options: ['pending', 'ready', 'reviewed'], labels: REVIEW_LABEL },
    ...(options.datasets.length > 1 ? [{ key: 'dataset', label: 'Journal', options: options.datasets.map((d) => d.datasetId), labels: Object.fromEntries(options.datasets.map((d) => [d.datasetId, d.datasetName])) }] : []),
    ...options.tags.map((g) => ({ key: 'tag', label: g.label, options: g.items.map((i) => i.key), labels: Object.fromEntries(g.items.map((i) => [i.key, i.label])) })),
  ].filter((g) => g.options.length);
  const valueOf = (k: string) => (TOP_FILTERS.includes(k) ? filters[k as TopFilter] : filters.dims[k]);
  const toggleValue = (k: string, v: string) => {
    const cur = listOf(valueOf(k));
    const next = (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]).join(FILTER_SEP);
    setFilters(TOP_FILTERS.includes(k) ? { ...filters, [k]: next || undefined } : { ...filters, dims: { ...filters.dims, [k]: next } });
  };
  // Every choice as a removable chip; dimensions that only arrive in links (weekday, session…) too.
  const chips = [
    ...groups.flatMap((g) => listOf(valueOf(g.key)).filter((v) => g.options.includes(v)).map((v) => ({ id: `${g.key}:${v}`, label: `${g.label}: ${g.labels?.[v] ?? v}`, remove: () => toggleValue(g.key, v) }))),
    ...Object.entries(filters.dims)
      .filter(([k, v]) => v && !groups.some((g) => g.key === k))
      .flatMap(([k, v]) => listOf(v).map((x) => ({ id: `${k}:${x}`, label: `${getDimension(k).label}: ${x}`, remove: () => toggleValue(k, x) }))),
  ];
  const activeFilters = chips.length + Number(!!(filters.from || filters.to));
  const rowsRef = useRef<HTMLTableSectionElement>(null);
  useFlip(rowsRef, useMemo(() => visible.map((t) => t.id).join(), [visible]));

  const header = (key: SortKey, label: string) => (
    <th className="num">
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
        <JournalHead count={0} />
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

  // Detail fields, minus what the row, tags and assessment already show.
  const optionalKeys = TRADE_FIELDS.filter(
    (f) =>
      !f.required &&
      ![
        'trade_notes', 'trading_plan', 'strategy', 'entry_price', 'exit_price', 'profit_loss_amount', 'management_style', ...TAG_FIELDS, 'behaviour_tags', 'technical_tags', 'positive_tags', 'negative_tags', 'psychology_tags', 'tags',
        'technical_review_tags', 'psychology_review_tags', 'review_rating', 'lesson', 'observations', 'review_status', 'trade_status', 'missed_reason',
      ].includes(f.key),
  );
  const hasAmount = trades.some((t) => amountOf(t) !== null);
  const hasManagement = options.managements.length > 0;

  return (
    <div className="journal">
      <JournalHead count={trades.length} />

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
      <CloseTradeDialog trade={closing} sync={sync} connector={connector} onClose={() => setClosing(null)} onClosed={reload} />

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
          <div className="filter-bar">
            <button className={`btn btn--sm btn--pill ${filtersOpen ? 'is-on' : ''}`} aria-expanded={filtersOpen} onClick={() => setFiltersOpen((o) => !o)}>
              Filters{activeFilters ? ` · ${activeFilters}` : ''}
            </button>
            {chips.map((c) => (
              <button key={c.id} className="tag-toggle is-active filter-chip btn--appear" onClick={c.remove} aria-label={`Remove ${c.label}`}>
                {c.label} <Icon name="x" size={12} />
              </button>
            ))}
            {(filters.from || filters.to) && (
              <button className="tag-toggle is-active filter-chip" onClick={() => setFilters({ ...filters, from: undefined, to: undefined })} aria-label="Remove date filter">
                {filters.from ? fmtDate(filters.from) : 'Start'} – {filters.to ? fmtDate(filters.to) : 'today'} <Icon name="x" size={12} />
              </button>
            )}
            {filtered && (
              <button className="btn btn--xs btn--ghost btn--appear" onClick={() => setFilters(NO_FILTERS)}>
                Clear all
              </button>
            )}
          </div>
          {filtersOpen && (
            <div className="filter-panel" role="group" aria-label="Filters">
              {groups.map((g, i) => (
                <div key={`${g.key}${i}`} className="filter-panel__group">
                  <span className="label">{g.label}</span>
                  <div className="filter-panel__options">
                    {g.options.map((o) => {
                      const on = listOf(valueOf(g.key)).includes(o);
                      return (
                        <button key={o} type="button" aria-pressed={on} className={`tag-toggle tag-toggle--neutral ${on ? 'is-active' : ''}`} onClick={() => toggleValue(g.key, o)}>
                          {g.labels?.[o] ?? o}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="filter-panel__foot">
                <button className="btn btn--primary btn--sm" onClick={() => setFiltersOpen(false)}>
                  Done
                </button>
              </div>
            </div>
          )}
          <span className="panel__aside muted">
            {visible.length} of {trades.length}
            {filtered && (
              <>
                {' · '}
                <a className="link" href={journalLink({ dims: filters.dims, from: filters.from, to: filters.to }, '#/performance')}>
                  Analyse these trades
                </a>
              </>
            )}
          </span>
        </header>

        <div className="table-wrap">
          <table className="preview-table journal-table">
            <thead>
              <tr>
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
                <th>Side</th>
                <th>Setup</th>
                {hasManagement && <th>Management</th>}
                <th>Session</th>
                {header('risk_percentage', 'Risk')}
                {header('result_r', 'Result')}
                {header('profit_loss_percentage', 'P/L %')}
                {hasAmount && <th className="num">P/L</th>}
                <th>Outcome</th>
                <th className="journal-table__end">Review</th>
              </tr>
            </thead>
            <tbody ref={rowsRef}>
              {visible.map((t) => {
                const open = expanded === t.id;
                const outcome = outcomeOf(t);
                const direction = optionalText(t, 'direction');
                const notes = optionalText(t, 'trade_notes');
                return (
                  <Fragment key={t.id}>
                    <tr data-flip={t.id} className={`row ${open ? 'is-open' : ''}`} onClick={(e) => keepPlace(e.currentTarget, () => setExpanded(open ? null : t.id))}>
                      <td className="jt-date">{fmtDate(t.trade_date)}</td>
                      <td className="strong jt-pair">{t.currency_pair}</td>
                      <td className="jt-opt">{direction ? <span className={`side side--${direction}`}>{direction === 'long' ? 'Long' : direction === 'short' ? 'Short' : direction}</span> : <span className="muted">—</span>}</td>
                      <td className="jt-setup">{t.setup}</td>
                      {hasManagement && <td className="jt-opt">{optionalText(t, 'management_style') ?? <span className="muted">—</span>}</td>}
                      <td className="jt-opt">{optionalText(t, 'trading_session') ?? <span className="muted">—</span>}</td>
                      <td className="num jt-opt">{fmtRisk(t.risk_percentage)}</td>
                      <td className={`num jt-r ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</td>
                      <td className={`num jt-pl ${signTone(t.profit_loss_percentage)}`}>{fmtPct(t.profit_loss_percentage)}</td>
                      {hasAmount && <td className={`num jt-opt ${signTone(amountOf(t))}`}>{fmtAmount(amountOf(t))}</td>}
                      <td className="jt-out">
                        <Badge tone={OUTCOME_TONE[outcome]}>{OUTCOME_LABEL[outcome]}</Badge>
                      </td>
                      <td className="journal-table__end">
                        {/* Two states only: amber until assessed, green once reviewed. */}
                        <span className={`review-dot review-dot--${reviewState(t)}`} title={reviewState(t) === 'reviewed' ? 'Reviewed' : 'Pending review'} aria-label={reviewState(t) === 'reviewed' ? 'Reviewed' : 'Pending review'} />
                        <button
                          className="icon-btn"
                          aria-expanded={open}
                          aria-label="Show and assess this trade"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpanded(open ? null : t.id);
                          }}
                        >
                          <Icon name={open ? 'chevronDown' : 'chevronRight'} />
                        </button>
                      </td>
                    </tr>
                    {open && (
                      <tr className="detail-row">
                        <td colSpan={10 + Number(hasAmount) + Number(hasManagement)}>
                          <TradeImages trade={t} live={live} />
                          <div className="trade-detail">
                            <div>
                              <div className="eyebrow">Notes</div>
                              <p className={notes ? '' : 'muted'}>{notes ?? 'No notes for this trade.'}</p>
                              {t.source.recordUrl && (
                                <a className="link" href={t.source.recordUrl} target="_blank" rel="noreferrer">
                                  Open in Notion <Icon name="external" size={12} />
                                </a>
                              )}
                              <PlanTick t={t} sync={sync} live={live} onEdit={editing.onEdit} />
                              <DeleteTrade t={t} sync={sync} live={live} onDeleted={reload} />
                              {(() => {
                                const m = moments && tradeMoment(t.source.recordId, momentList);
                                return (
                                  m && (
                                    <button className="btn btn--ghost btn--sm journal__moment" onClick={() => moments!.open(m)}>
                                      Open its Moment · logged {momentTime(m) ? `at ${momentTime(m)}` : momentDay(m)}
                                    </button>
                                  )
                                );
                              })()}
                            </div>
                            <TradeTags trade={t} />
                            <dl className="trade-detail__fields">
                              {optionalKeys.map((f) => {
                                const v = formatOptional(t.optional[f.key], f.key);
                                return (
                                  <div key={f.key} className={ROW_FIELDS.includes(f.key) ? 'jt-dup' : undefined}>
                                    <dt className="eyebrow">{f.label}</dt>
                                    <dd className={v ? '' : 'muted'}>{v ?? '—'}</dd>
                                  </div>
                                );
                              })}
                              <div>
                                <dt className="eyebrow">Source</dt>
                                <dd>{t.source.datasetName}</dd>
                              </div>
                            </dl>
                          </div>
                          <div className="journal-assess">
                            <h3 className="label">
                              Assessment <span className={`badge ${STATE_BADGE[reviewState(t)]}`}>{REVIEW_STATUS[reviewState(t)]}</span>
                            </h3>
                            <TradeAssessment t={t} {...editing} />
                          </div>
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
      </section>

    </div>
  );
}

export const JOURNAL_TABS = [
  { key: 'taken', label: 'Taken', href: '#/journal' },
  { key: 'missed', label: 'Missed', href: '#/missed' },
];

function JournalHead({ count, actions }: { count: number; actions?: React.ReactNode }) {
  return <PageHeader title="Journal" meta={count > 0 ? count : undefined} description="Every trade you've taken, standardised from your Notion journal." actions={actions} tabs={JOURNAL_TABS} activeTab="taken" />;
}
