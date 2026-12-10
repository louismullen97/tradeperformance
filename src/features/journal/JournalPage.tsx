import type { LocalStorageRows } from '../../domain/centre/playbook';
import { momentDay, momentTime, tradeMoment, type Moment } from '../../domain/moments/moments';
import { applyFilter } from '../../domain/analytics/analytics';
import { DIMENSIONS, getDimension } from '../../domain/analytics/dimensions';
import { journalLink, parseJournalQuery, type JournalQuery } from '../../domain/journal/journalQuery';
import { REVIEW_STATUS, reviewState, type ReviewState } from '../../domain/review/tradeReview';
import { TradeImages } from './TradeImages';
import { TradeAssessment } from '../review/RatingReview';
import { useTradeEditing } from '../review/useTradeEditing';
import type { DataSourceConnector } from '../../domain/source/types';
import type { TradeSync } from '../../domain/trades/writeback';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TRADE_FIELDS } from '../../domain/fields/registry';
import { tagGroup, tagGroups, tagsOf, toneOf } from '../../domain/tags/tags';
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
  const [filters, setFiltersState] = useState<Filters>(() => parseJournalQuery(location.hash));
  // Keep the filters in the URL so any page can link to "these trades", without a hashchange re-render.
  const setFilters = (f: Filters) => {
    setFiltersState(f);
    history.replaceState(null, '', journalLink(f));
  };
  const setDim = (key: string, value: string) => setFilters({ ...filters, dims: { ...filters.dims, [key]: value } });
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'trade_date', dir: -1 });
  const [expanded, setExpanded] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState('');
  const filterRef = useRef<HTMLDivElement>(null);
  // Close the filter panel on Escape or a click outside it.
  useEffect(() => {
    if (!filtersOpen) return;
    const onDown = (e: MouseEvent) => !filterRef.current?.contains(e.target as Node) && setFiltersOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFiltersOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [filtersOpen]);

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
  const editing = useTradeEditing(trades, setTrades, { sync, connector, live });

  const options = useMemo(() => {
    const all = trades ?? [];
    return {
      pairs: uniq(all.map((t) => t.currency_pair)),
      setups: uniq(all.map((t) => t.setup)),
      managements: uniq(all.map((t) => optionalText(t, 'management_style'))),
      directions: uniq(all.flatMap(getDimension('direction').values)),
      accounts: uniq(all.flatMap(accountsOf)),
      datasets: [...new Map(all.map((t) => [t.source.datasetId, t.source])).values()],
      tags: tagGroups(all).flatMap((g) => [...new Set(all.flatMap(g.values))].sort((a, b) => a.localeCompare(b)).map((tag) => ({ key: `${g.key}${TAG_SEP}${tag}`, label: `${g.label}: ${tag}` }))),
    };
  }, [trades]);

  const groups = useMemo(() => tagGroups(trades ?? []), [trades]);
  const visible = useMemo(() => {
    const f = filters;
    const q = query.trim().toLowerCase();
    return applyFilter(trades ?? [], { dims: f.dims, from: f.from, to: f.to }, DIMENSIONS)
      .filter(
        (t) =>
          (!f.review || reviewState(t) === f.review) &&
          (!f.outcome || outcomeOf(t) === f.outcome) &&
          (!f.dataset || t.source.datasetId === f.dataset) &&
          (!f.tag || tagGroup(f.tag.split(TAG_SEP)[0]).values(t).includes(f.tag.split(TAG_SEP)[1])) &&
          (!q ||
            [t.currency_pair, t.setup, optionalText(t, 'management_style'), optionalText(t, 'trading_session'), ...accountsOf(t), ...groups.flatMap((g) => g.values(t))]
              .join(' ')
              .toLowerCase()
              .includes(q)),
      )
      .sort((a, b) => {
        const av = a[sort.key];
        const bv = b[sort.key];
        const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
        return cmp * sort.dir || a.id.localeCompare(b.id);
      });
  }, [trades, filters, sort, query, groups]);

  const s = useMemo(() => summarise(visible), [visible]);
  const filtered = Object.values(filters.dims).some(Boolean) || Object.entries(filters).some(([k, v]) => k !== 'dims' && v);
  const activeFilters = Object.values(filters.dims).filter(Boolean).length + (['review', 'outcome', 'tag', 'dataset'] as const).filter((k) => filters[k]).length + Number(!!(filters.from || filters.to));
  const pairs = (xs: string[], labels?: Record<string, string>): [string, string][] => xs.map((x) => [x, labels?.[x] ?? x]);
  const dimField = (key: string, label: string, xs: string[]) => ({ label, value: filters.dims[key] ?? '', options: pairs(xs), set: (v: string) => setDim(key, v) });
  const filterGroups = [
    {
      title: 'Trade',
      fields: [
        dimField('currency_pair', 'Pair', options.pairs),
        ...(options.directions.length ? [dimField('direction', 'Side', options.directions)] : []),
        { label: 'Outcome', value: filters.outcome ?? '', options: pairs(['win', 'loss', 'breakeven'], OUTCOME_LABEL), set: (v: string) => setFilters({ ...filters, outcome: (v || undefined) as Filters['outcome'] }) },
      ],
    },
    {
      title: 'Strategy',
      fields: [dimField('setup', 'Setup', options.setups), ...(options.managements.length ? [dimField('management_style', 'Management', options.managements)] : [])],
    },
    {
      title: 'Organisation',
      fields: [
        ...(options.accounts.length ? [dimField('account', 'Account', options.accounts)] : []),
        ...(options.tags.length ? [{ label: 'Tags', value: filters.tag ?? '', options: options.tags.map((o): [string, string] => [o.key, o.label]), set: (v: string) => setFilters({ ...filters, tag: v || undefined }) }] : []),
        ...(options.datasets.length > 1
          ? [{ label: 'Journal', value: filters.dataset ?? '', options: options.datasets.map((d): [string, string] => [d.datasetId, d.datasetName]), set: (v: string) => setFilters({ ...filters, dataset: v || undefined }) }]
          : []),
      ],
    },
    {
      title: 'Review',
      fields: [{ label: 'Status', value: filters.review ?? '', options: pairs(['pending', 'ready', 'reviewed'], REVIEW_LABEL), set: (v: string) => setFilters({ ...filters, review: (v || undefined) as Filters['review'] }) }],
    },
  ].filter((g) => g.fields.length);
  const chips = [
    ...Object.entries(filters.dims)
      .filter(([, v]) => v)
      .map(([k, v]) => ({ key: k, label: getDimension(k).label === 'Direction' ? 'Side' : getDimension(k).label, value: v, clear: () => setDim(k, '') })),
    ...(filters.outcome ? [{ key: 'outcome', label: 'Outcome', value: OUTCOME_LABEL[filters.outcome], clear: () => setFilters({ ...filters, outcome: undefined }) }] : []),
    ...(filters.tag ? [{ key: 'tag', label: 'Tag', value: filters.tag.split(TAG_SEP)[1], clear: () => setFilters({ ...filters, tag: undefined }) }] : []),
    ...(filters.review ? [{ key: 'review', label: 'Review', value: REVIEW_LABEL[filters.review], clear: () => setFilters({ ...filters, review: undefined }) }] : []),
    ...(filters.dataset
      ? [{ key: 'dataset', label: 'Journal', value: options.datasets.find((d) => d.datasetId === filters.dataset)?.datasetName ?? filters.dataset, clear: () => setFilters({ ...filters, dataset: undefined }) }]
      : []),
    ...(filters.from || filters.to
      ? [{ key: 'dates', label: 'Dates', value: `${filters.from ? fmtDate(filters.from) : 'Start'} – ${filters.to ? fmtDate(filters.to) : 'today'}`, clear: () => setFilters({ ...filters, from: undefined, to: undefined }) }]
      : []),
  ];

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
        'trade_notes', 'profit_loss_amount', 'management_style', 'behaviour_tags', 'technical_tags', 'positive_tags', 'negative_tags', 'psychology_tags', 'tags',
        'technical_review_tags', 'psychology_review_tags', 'review_rating', 'lesson', 'review_status', 'trade_status', 'missed_reason',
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
        <header className="panel__head panel__head--wrap journal-tools">
          <label className="journal-search">
            <Icon name="search" size={14} />
            <input type="search" placeholder="Search pair, setup or tag" aria-label="Search trades" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="journal-filter" ref={filterRef}>
            <button className={`btn btn--sm ${filtersOpen ? 'is-active' : ''}`} aria-expanded={filtersOpen} aria-controls="journal-filter-panel" onClick={() => setFiltersOpen((o) => !o)}>
              <Icon name="filter" size={14} /> Filters
              {activeFilters > 0 && <span className="journal-filter__count">{activeFilters}</span>}
            </button>
            {filtersOpen && (
              <div className="journal-filter__panel" id="journal-filter-panel" role="dialog" aria-label="Filters">
                {filterGroups.map((g) => (
                  <div key={g.title} className="journal-filter__group">
                    <h3 className="eyebrow">{g.title}</h3>
                    {g.fields.map((f) => (
                      <div key={f.label} className="journal-filter__field">
                        <span>{f.label}</span>
                        <div className="journal-filter__opts">
                          {f.options.map(([v, l]) => (
                            <button key={v} type="button" aria-pressed={f.value === v} onClick={() => f.set(f.value === v ? '' : v)}>
                              {l}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
                <footer className="journal-filter__foot">
                  <span className="num">
                    {visible.length} {visible.length === 1 ? 'trade matches' : 'trades match'}
                  </span>
                  {filtered && (
                    <button className="btn btn--sm btn--ghost" onClick={() => setFilters(NO_FILTERS)}>
                      Clear all
                    </button>
                  )}
                  <button className="btn btn--sm btn--primary" onClick={() => setFiltersOpen(false)}>
                    Done
                  </button>
                </footer>
              </div>
            )}
          </div>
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
        {chips.length > 0 && (
          <div className="journal-chips">
            {chips.map((c) => (
              <button key={c.key} className="journal-chip" onClick={c.clear} aria-label={`Remove ${c.label} filter`}>
                <span>{c.label}</span> {c.value} <Icon name="x" size={12} />
              </button>
            ))}
            <button className="btn btn--xs btn--ghost" onClick={() => setFilters(NO_FILTERS)}>
              Clear all
            </button>
          </div>
        )}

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
            <tbody>
              {visible.map((t) => {
                const open = expanded === t.id;
                const outcome = outcomeOf(t);
                const direction = optionalText(t, 'direction');
                const notes = optionalText(t, 'trade_notes');
                return (
                  <Fragment key={t.id}>
                    <tr className={`row ${open ? 'is-open' : ''}`} onClick={() => setExpanded(open ? null : t.id)}>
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
