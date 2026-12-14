import { useEffect, useMemo, useRef, useState } from 'react';
import { ChartExport } from '../../ui/ChartExport';
import {
  applyFilter,
  availableTagSources,
  breakdown,
  performance,
  PERIODS,
  presetRange,
  tagDifference,
  MIN_TAG_SAMPLE,
  type RangePreset,
  type TradeFilter,
} from '../../domain/analytics/analytics';
import { availableDimensions, distinctValues, getDimension } from '../../domain/analytics/dimensions';
import type { TradeRepository } from '../../domain/trades/repository';
import { cumulativeR } from '../../domain/trades/summary';
import type { StandardTrade } from '../../domain/trades/types';
import { EquityCurve } from '../../ui/charts/EquityCurve';
import { takenOnly } from '../../domain/trades/status';
import { hasTags, type TagRef } from '../../domain/analytics/strategy';
import { tagGroups } from '../../domain/tags/tags';
import { BreakdownTable, DivergingBar, MIN_SAMPLE } from './BreakdownTable';
import { journalLink, parseJournalQuery, type JournalQuery } from '../../domain/journal/journalQuery';
import type { ProjectScope } from '../../domain/lab/projects';
import { PerformanceTabs } from './PerformanceTabs';
import { FilterSelect } from '../../ui/FilterSelect';
import { fmtDate, fmtPct, fmtR, fmtWinRate, Icon, signTone, Stat } from '../../ui/primitives';


/** Dimensions offered as filters, in the order traders think about them. */
const FILTER_KEYS = ['strategy', 'timeframe', 'management_style', 'trading_session', 'currency_pair', 'direction', 'entry_type', 'account'];

/** `scope`: inside a Lab project, without the Analyse header, its links staying in the project. */
export function PerformanceOverview({ trades: repo, scope }: { trades: TradeRepository; scope?: ProjectScope }) {
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  // Filters live in the URL, in the Journal's format, so "these trades" link both ways.
  const [query, setQueryState] = useState<JournalQuery>(() => parseJournalQuery(location.hash));
  const setQuery = (q: JournalQuery) => {
    setQueryState(q);
    history.replaceState(null, '', journalLink(q, scope?.performance ?? '#/performance'));
  };
  const dims = query.dims;
  const setDims = (d: Record<string, string>) => setQuery({ ...query, dims: d });
  const preset = PERIODS.find((p) => {
    const r = presetRange(p.key);
    return r.from === query.from && r.to === query.to;
  })?.key;
  const setPreset = (k: RangePreset) => setQuery({ ...query, ...presetRange(k) });
  const [groupBy, setGroupBy] = useState('setup');
  const [tagSource, setTagSource] = useState<string>('all');
  // Tags clicked in "Winners vs losers by tag": only trades carrying all of them.
  const [tags, setTags] = useState<TagRef[]>([]);
  const toggleTag = (r: TagRef) =>
    setTags((cur) => (cur.some((c) => c.groupKey === r.groupKey && c.tag === r.tag) ? cur.filter((c) => !(c.groupKey === r.groupKey && c.tag === r.tag)) : [...cur, r]));

  useEffect(() => void repo.list().then((l) => setAll(takenOnly(l))), [repo]);

  const dimensions = useMemo(() => availableDimensions(all ?? []), [all]);
  const setupDim = dimensions.find((d) => d.key === 'setup');
  const filterDims = FILTER_KEYS.map((k) => dimensions.find((d) => d.key === k)).filter((d) => !!d);
  const filter: TradeFilter = { dims, from: query.from, to: query.to };
  const trades = useMemo(() => applyFilter(all ?? [], filter, dimensions).filter((t) => hasTags(t, tags)), [all, query, dimensions, tags]); // eslint-disable-line react-hooks/exhaustive-deps
  const perf = useMemo(() => performance(trades), [trades]);
  const few = perf.count > 0 && perf.count < MIN_SAMPLE ? `Only ${perf.count} trade${perf.count === 1 ? '' : 's'}: too few to rely on` : null;
  const equity = useMemo(() => {
    const sorted = [...trades].sort((a, b) => a.trade_date.localeCompare(b.trade_date));
    return cumulativeR(sorted).map((p, i) => ({ ...p, tradeR: sorted[i].result_r, label: `${sorted[i].currency_pair} ${sorted[i].setup}` }));
  }, [trades]);

  // A project: its own tag categories (Structure, Management…) come first, and a column with one value (its single setup) is no comparison.
  const catDims = useMemo(() => (scope ? tagGroups(all ?? []).filter((g) => g.kind === 'custom') : []), [all, scope]);
  const groupDims = [...catDims, ...dimensions.filter((d) => (!dims[d.key] || d.key === 'weekday') && !(scope && distinctValues(all ?? [], d).length < 2))];
  const activeGroup = groupDims.find((d) => d.key === groupBy) ?? groupDims[0];
  const rows = useMemo(() => (activeGroup ? breakdown(trades, activeGroup) : []), [trades, activeGroup]);

  const tagSources = useMemo(() => availableTagSources(all ?? []), [all]);
  const tagRows = useMemo(
    () => tagDifference(trades, tagSource === 'all' ? tagSources : tagSources.filter((s) => s.key === tagSource)),
    [trades, tagSources, tagSource],
  );

  if (!all) return null;
  const filtered = preset !== 'all' || Object.values(dims).some(Boolean) || tags.length > 0;
  const extraDims = Object.entries(dims).filter(([k, v]) => v && !FILTER_KEYS.includes(k));

  return (
    <div className="page">
      {!scope && <PerformanceTabs active="overview" />}

      {all.length === 0 ? (
        <div className="panel empty-state">
          <h2 className="step-title">Nothing to analyse yet</h2>
          <p className="step-sub">Import a journal to see breakdowns by setup, session and tags.</p>
          <a className="btn btn--primary" href="#/settings">
            Import trades <Icon name="arrowRight" />
          </a>
        </div>
      ) : (
        <>
          {/* One filter row, above everything it affects. */}
          <div className="filter-bar">
            <div className="segmented" role="radiogroup" aria-label="Date range">
              {PERIODS.map((p) => (
                <button key={p.key} role="radio" aria-checked={preset === p.key} className={preset === p.key ? 'is-active' : ''} onClick={() => setPreset(p.key)}>
                  {p.label}
                </button>
              ))}
            </div>
            {!preset && (
              <button className="btn btn--xs btn--ghost filter-chip" onClick={() => setPreset('all')} aria-label="Remove date filter">
                {query.from ? fmtDate(query.from) : 'Start'} – {query.to ? fmtDate(query.to) : 'today'} <Icon name="x" size={12} />
              </button>
            )}
            <div className="filters">
              {filterDims.map((d) => (
                <FilterSelect
                  key={d.key}
                  label={d.label}
                  value={dims[d.key] ?? ''}
                  options={distinctValues(all, d)}
                  onChange={(v) => setDims({ ...dims, [d.key]: v })}
                />
              ))}
              {extraDims.map(([k, v]) => (
                <button key={k} className="btn btn--xs btn--ghost filter-chip" onClick={() => setDims({ ...dims, [k]: '' })} aria-label={`Remove ${getDimension(k).label} filter`}>
                  {getDimension(k).label}: {v} <Icon name="x" size={12} />
                </button>
              ))}
              {tags.map((c) => (
                <button key={c.groupKey + c.tag} className="btn btn--xs filter-chip is-on" onClick={() => toggleTag(c)} aria-label={`Remove ${c.tag} filter`}>
                  {c.tag} <Icon name="x" size={12} />
                </button>
              ))}
              {filtered && (
                <button className="btn btn--xs btn--ghost" onClick={() => (setQuery({ dims: {} }), setTags([]))}>
                  <Icon name="x" size={12} /> Clear
                </button>
              )}
            </div>
            {filtered && (
              <a className="link small filter-bar__end" href={journalLink(query, scope?.journal)}>
                View these {trades.length} trades in the Journal <Icon name="arrowRight" size={12} />
              </a>
            )}
          </div>

          {setupDim && (
            <nav className="pills" aria-label="Setups">
              {['', ...distinctValues(all, setupDim)].map((v) => (
                <button key={v || 'all'} className={`pill ${(dims.setup ?? '') === v ? 'is-active' : ''}`} aria-pressed={(dims.setup ?? '') === v} onClick={() => setDims({ ...dims, setup: v })}>
                  {v || 'All setups'}
                </button>
              ))}
            </nav>
          )}

          <div className="metrics metrics--6">
            <Stat label={filtered ? 'Trades (filtered)' : 'Trades'} value={perf.count} foot={`${perf.wins}W · ${perf.losses}L · ${perf.breakeven} BE`} />
            <Stat label="Win rate" value={fmtWinRate(perf.winRate)} foot={few ?? 'Breakevens excluded'} />
            <Stat label="Net R" value={fmtR(perf.netR)} tone={perf.netR > 0 ? 'positive' : perf.netR < 0 ? 'negative' : undefined} foot={`Net ${fmtPct(perf.netPl)}`} />
            <Stat label="Expectancy" value={fmtR(perf.avgR)} foot={`Avg win ${fmtR(perf.avgWinR)} · loss ${fmtR(perf.avgLossR)}`} />
            <Stat label="Profit factor" value={perf.profitFactor === null ? '—' : perf.profitFactor.toFixed(2)} foot={few ?? 'R won ÷ R lost'} />
            <Stat label="Max drawdown" value={perf.maxDrawdownR ? `\u2212${perf.maxDrawdownR.toFixed(2)}R` : '0R'} tone={perf.maxDrawdownR ? 'negative' : undefined} foot={`Streaks ${perf.longestWinStreak}W / ${perf.longestLossStreak}L`} />
          </div>

          <section className="panel">
            <header className="panel__head">
              <h3 className="section-title">Equity curve · cumulative R</h3>
              <ChartExport target={chartRef} title="Equity curve · cumulative R" subtitle={`${trades.length} trades · ${fmtR(perf.netR)}`} />
              <span className="panel__aside muted">{trades.length} trades</span>
            </header>
            <div className="panel__body" ref={chartRef}>
              <EquityCurve points={equity} height={240} ariaLabel={`Cumulative R for the filtered trades, ending at ${fmtR(perf.netR)}`} />
            </div>
          </section>

          {activeGroup && (
            <section className="panel">
              <header className="panel__head panel__head--wrap">
                <h3 className="section-title">Breakdown</h3>
                <div className="tabs" role="tablist" aria-label="Group by">
                  {groupDims.map((d) => (
                    <button key={d.key} role="tab" aria-selected={activeGroup.key === d.key} className={`tab ${activeGroup.key === d.key ? 'is-active' : ''}`} onClick={() => setGroupBy(d.key)}>
                      {d.label}
                    </button>
                  ))}
                </div>
              </header>
              <BreakdownTable
                rows={rows}
                label={activeGroup.label}
                onSelect={(v) => (catDims.includes(activeGroup as (typeof catDims)[number]) ? toggleTag({ groupKey: activeGroup.key, tag: v }) : setDims({ ...dims, [activeGroup.key]: v }))}
              />
            </section>
          )}

          <TagAnalysis rows={tagRows} sources={tagSources} source={tagSource} onSource={setTagSource} trades={trades} perfWins={perf.wins} perfLosses={perf.losses} picked={tags} onPick={toggleTag} />
        </>
      )}
    </div>
  );
}

export function TagAnalysis({
  rows,
  sources,
  source,
  onSource,
  trades,
  perfWins,
  perfLosses,
  picked = [],
  onPick,
}: {
  rows: ReturnType<typeof tagDifference>;
  sources: ReturnType<typeof availableTagSources>;
  source: string;
  onSource: (s: string) => void;
  trades: StandardTrade[];
  perfWins: number;
  perfLosses: number;
  /** Tags the page is filtered by; clicking a tag adds or removes it. */
  picked?: TagRef[];
  onPick?: (r: TagRef) => void;
}) {
  // Low-sample rows are mostly noise: hidden until asked for.
  const [showLow, setShowLow] = useState(false);
  const lowCount = rows.filter((r) => r.lowSample).length;
  const shownRows = showLow ? rows : rows.filter((r) => !r.lowSample);
  const maxDiff = Math.max(0.1, ...shownRows.map((r) => Math.abs(r.difference)));
  return (
    <section className="panel">
      <header className="panel__head panel__head--wrap">
        <div>
          <h3 className="section-title">Winners vs losers by tag</h3>
          <p className="panel__sub">
            How often each tag appears on winning trades compared with losing trades, across {perfWins} wins and {perfLosses} losses.
            {onPick && ' Click a tag to see only trades with it.'}
          </p>
        </div>
        {sources.length > 1 && (
          <div className="tabs" role="tablist" aria-label="Tag group">
            <button role="tab" aria-selected={source === 'all'} className={`tab ${source === 'all' ? 'is-active' : ''}`} onClick={() => onSource('all')}>
              All
            </button>
            {sources.map((s) => (
              <button key={s.key} role="tab" aria-selected={source === s.key} className={`tab ${source === s.key ? 'is-active' : ''}`} onClick={() => onSource(s.key)}>
                {s.label}
              </button>
            ))}
          </div>
        )}
      </header>

      {sources.length === 0 ? (
        <div className="panel__body muted">
          No tags imported yet. Map your Positive / Negative tag columns in <a className="link" href="#/settings">Settings</a> and re-import.
        </div>
      ) : rows.length === 0 || trades.length === 0 ? (
        <div className="panel__body muted">No tagged trades in this selection.</div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="preview-table breakdown-table tag-table">
              <thead>
                <tr>
                  <th>Tag</th>
                  <th className="num tag-wide">Trades</th>
                  <th className="tag-wide">Win rate with tag</th>
                  <th className="bar-col">Wins vs losses</th>
                  <th className="num">Avg R</th>
                </tr>
              </thead>
              <tbody>
                {shownRows.map((r) => {
                  const on = picked.some((p) => p.groupKey === r.sourceKey && p.tag === r.tag);
                  const pts = `${r.difference > 0 ? '+' : ''}${(r.difference * 100).toFixed(0)} pts`;
                  return (
                    <tr
                      key={`${r.source}:${r.tag}`}
                      className={`${onPick ? 'is-clickable' : ''} ${on ? 'is-selected' : ''} ${r.lowSample ? 'is-low' : ''}`}
                      onClick={onPick ? () => onPick({ groupKey: r.sourceKey, tag: r.tag }) : undefined}
                      aria-selected={onPick ? on : undefined}
                    >
                      <td className="strong">
                        {r.tag}
                        {r.lowSample && (
                          <span className="low-sample" title="Too few trades to rely on">
                            {r.trades} trade{r.trades === 1 ? '' : 's'}
                          </span>
                        )}
                        {source === 'all' && sources.length > 1 && <span className="tag-group">{r.source}</span>}
                      </td>
                      <td className="num tag-wide">{r.trades}</td>
                      <td className="tag-wide">
                        <div className="winrate">
                          <span className="winrate__bar" aria-hidden="true">
                            <span style={{ width: `${(r.winRateWith ?? 0) * 100}%` }} />
                          </span>
                          <span className="num">{fmtWinRate(r.winRateWith)}</span>
                          <span className="muted small">vs {fmtWinRate(r.winRateWithout)}</span>
                        </div>
                      </td>
                      <td className="bar-col" title={`On ${(r.inWins * 100).toFixed(0)}% of wins and ${(r.inLosses * 100).toFixed(0)}% of losses`}>
                        <DivergingBar value={r.difference} max={maxDiff} label={pts} />
                      </td>
                      <td className={`num ${signTone(r.avgRWith)}`}>{fmtR(r.avgRWith)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {lowCount > 0 && (
            <button className="btn btn--xs btn--ghost low-sample-toggle" onClick={() => setShowLow((v) => !v)}>
              {showLow ? 'Hide' : 'Show'} {lowCount} low-sample tag{lowCount === 1 ? '' : 's'}
            </button>
          )}
          <p className="panel__note muted">
            <Icon name="info" size={12} /> Wins vs losses: green means the tag shows up more on winners, red more on losers. +40 pts means, say, on 50% of
            wins but only 10% of losses. “vs” is the win rate without the tag. Tags on fewer than {MIN_TAG_SAMPLE} trades are hidden or greyed — they may be noise.
          </p>
        </>
      )}
    </section>
  );
}
