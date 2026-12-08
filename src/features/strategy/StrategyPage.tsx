import { useEffect, useMemo, useState } from 'react';
import {
  evidenceBySource,
  loserTags,
  MIN_TAG_SAMPLE,
  planSuggestions,
  setupTrend,
  STATUS_LABEL,
  STATUSES,
  strategySetups,
  strategyTrades,
  tagImpact,
  tradeYears,
  type Suggestion,
  type TagImpact,
} from '../../domain/analytics/strategy';
import { activeFocusAreas, MAX_ACTIVE_FOCUS } from '../../domain/review/focus';
import { planKey, type PlanItem, type PlanRepository } from '../../domain/review/daily';
import { periodRange } from '../../domain/analytics/review';
import type { TradeRepository } from '../../domain/trades/repository';
import type { TradeStatus } from '../../domain/trades/status';
import type { TradeSummary } from '../../domain/trades/summary';
import type { StandardTrade } from '../../domain/trades/types';
import { journalLink } from '../../domain/journal/journalQuery';
import { PerformanceTabs } from '../performance/PerformanceTabs';
import { fmtR, fmtWinRate, Icon, signTone, Stat } from '../../ui/primitives';

const STATUS_HINT: Record<TradeStatus, string> = {
  taken: 'Real trades — the only ones in your P/L',
  missed: 'Valid setups you didn’t take',
  backtest: 'Studied on charts or observed, no risk',
};

const pf = (n: number | null) => (n === null ? '—' : n.toFixed(2));
const pct = (n: number) => `${Math.round(n * 100)}%`;

function EvidenceRow({ label, hint, s, strong }: { label: string; hint?: string; s: TradeSummary; strong?: boolean }) {
  return (
    <tr className={strong ? 'strategy-total' : undefined}>
      <td>
        <span className={strong ? 'strong' : undefined}>{label}</span>
        {hint && <span className="strategy-hint">{hint}</span>}
      </td>
      <td className="num">{s.count}</td>
      <td className="num">{s.count ? fmtWinRate(s.winRate) : '—'}</td>
      <td className={`num ${signTone(s.avgR)}`}>{s.count ? fmtR(s.avgR) : '—'}</td>
      <td className={`num ${signTone(s.netR)}`}>{s.count ? fmtR(s.netR) : '—'}</td>
      <td className="num">{s.count ? pf(s.profitFactor) : '—'}</td>
    </tr>
  );
}

function ShareBars({ i }: { i: TagImpact }) {
  return (
    <div className="share-bars" aria-label={`In ${pct(i.inWinners)} of winners and ${pct(i.inLosers)} of losers`}>
      <span className="share-bars__row">
        <span className="share-bars__label">Winners</span>
        <span className="share-bars__track"><span className="share-bars__fill share-bars__fill--gain" style={{ width: pct(i.inWinners) }} /></span>
        <span className="num small">{pct(i.inWinners)}</span>
      </span>
      <span className="share-bars__row">
        <span className="share-bars__label">Losers</span>
        <span className="share-bars__track"><span className="share-bars__fill share-bars__fill--loss" style={{ width: pct(i.inLosers) }} /></span>
        <span className="num small">{pct(i.inLosers)}</span>
      </span>
    </div>
  );
}

function tagClass(i: TagImpact) {
  if (i.tone === 'good') return 'tag tag--gain';
  if (i.tone === 'bad') return 'tag tag--loss';
  return 'tag';
}

export function StrategyPage({ trades: repo, setup: routeSetup, plans }: { trades: TradeRepository; setup?: string; plans: PlanRepository }) {
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  const [statuses, setStatuses] = useState<TradeStatus[]>(STATUSES);
  const [year, setYear] = useState<string | null>(null);
  const [group, setGroup] = useState<string>('all');
  const [showLow, setShowLow] = useState(false);
  const [trendBy, setTrendBy] = useState<'quarter' | 'year'>('quarter');
  const [, setPlanVersion] = useState(0);
  useEffect(() => void repo.list().then(setAll), [repo]);

  const setups = useMemo(() => strategySetups(all ?? []), [all]);
  const active = setups.find((s) => s.key === routeSetup) ?? setups[0];
  const years = useMemo(() => tradeYears(all ?? []), [all]);
  const trades = useMemo(() => (active ? strategyTrades(all ?? [], { setup: active.key, statuses, year }) : []), [all, active, statuses, year]);
  const evidence = useMemo(() => evidenceBySource(trades), [trades]);
  const impacts = useMemo(() => tagImpact(trades), [trades]);
  const leaks = useMemo(() => loserTags(impacts), [impacts]);
  const suggestions = useMemo(() => (active ? planSuggestions(active.label, impacts) : []), [active, impacts]);
  const trend = useMemo(() => setupTrend(trades, trendBy), [trades, trendBy]);

  if (!all) return null;

  const header = (
    <>
      <PerformanceTabs
        active="setups"
        description="Everything you've recorded for each setup — live, missed and backtested — pooled across years, so you can see which conditions and habits actually move the result."
      />
      {setups.length > 0 && (
        <nav className="pills" aria-label="Setups">
          {setups.map((s) => (
            <a key={s.key} href={`#/strategy/${encodeURIComponent(s.key)}`} className={`pill ${s.key === active?.key ? 'is-active' : ''}`} aria-current={s.key === active?.key ? 'page' : undefined}>
              {s.label} <span className="subnav__badge">{s.total}</span>
            </a>
          ))}
        </nav>
      )}
    </>
  );

  if (!active) {
    return (
      <div className="page">
        {header}
        <section className="panel">
          <p className="panel__body muted">
            No setups yet. Give your trades a Setup Type in Notion (3 Touch, 2 Touch, Insurance Entry, V-Shape…) and sync — each setup gets its own page here. Log backtests in the same journal with Trade Status = Backtest.
          </p>
        </section>
      </div>
    );
  }

  const toggleStatus = (s: TradeStatus) =>
    setStatuses((cur) => (cur.includes(s) ? (cur.length > 1 ? cur.filter((x) => x !== s) : cur) : STATUSES.filter((x) => x === s || cur.includes(x))));

  const groups = [...new Map(impacts.map((i) => [i.groupKey, i.group])).entries()];
  const inGroup = impacts.filter((i) => group === 'all' || i.groupKey === group);
  const lowCount = inGroup.filter((i) => i.lowSample).length;
  const shown = showLow ? inGroup : inGroup.filter((i) => !i.lowSample);
  const focusEntries = activeFocusAreas(plans.entries());
  const focusedSources = new Set(plans.entries().filter((e) => e.item.source).map((e) => e.item.source!));
  const sourceOf = (s: Suggestion) => `${s.groupKey}=${s.tag}`;
  const addFocus = (s: Suggestion) => {
    if (focusEntries.length >= MAX_ACTIVE_FOCUS && !window.confirm(`You already have ${focusEntries.length} active focus areas. We suggest no more than ${MAX_ACTIVE_FOCUS} at a time — add another anyway?`)) return;
    const today = new Date().toISOString().slice(0, 10);
    const key = planKey('month', periodRange('month', today).start);
    const item: PlanItem = { id: `p${Date.now().toString(36)}`, text: `${s.tag} (${active.label})`, status: 'open', source: sourceOf(s), goal: 'fewer', start: today };
    plans.set(key, [...plans.get(key), item]);
    setPlanVersion((v) => v + 1);
  };

  const live = evidence.sources.find((e) => e.status === 'taken')!.stats;
  const study = summariseCounts(evidence.sources.filter((e) => e.status !== 'taken').map((e) => e.stats));

  return (
    <div className="page">
      {header}

      <div className="filter-bar">
        {active.counts.taken > 0 && (
          // shortcut: matches the setup's main spelling only; variants ("3 touch") need a setup-key filter in the Journal.
          <a className="link small filter-bar__end" href={journalLink({ dims: { setup: active.label } })}>
            View {active.counts.taken} live trade{active.counts.taken === 1 ? '' : 's'} in the Journal <Icon name="arrowRight" size={12} />
          </a>
        )}
        <div className="segmented" role="group" aria-label="Include">
          {STATUSES.map((s) => (
            <button key={s} aria-pressed={statuses.includes(s)} className={statuses.includes(s) ? 'is-active' : ''} onClick={() => toggleStatus(s)} title={STATUS_HINT[s]}>
              {STATUS_LABEL[s]} <span className="muted small">{active.counts[s]}</span>
            </button>
          ))}
        </div>
        <div className="segmented" role="radiogroup" aria-label="Year">
          <button role="radio" aria-checked={year === null} className={year === null ? 'is-active' : ''} onClick={() => setYear(null)}>
            All years
          </button>
          {years.map((y) => (
            <button key={y} role="radio" aria-checked={year === y} className={year === y ? 'is-active' : ''} onClick={() => setYear(y)}>
              {y}
            </button>
          ))}
        </div>
      </div>

      <div className="metrics">
        <Stat label="Sample" value={evidence.combined.count} foot={`${live.count} live · ${study} missed/backtest`} />
        <Stat label="Win rate" value={fmtWinRate(evidence.combined.winRate)} foot="All included trades" />
        <Stat label="Expectancy" value={fmtR(evidence.combined.avgR)} tone={(evidence.combined.avgR ?? 0) > 0 ? 'positive' : (evidence.combined.avgR ?? 0) < 0 ? 'negative' : undefined} foot="Average R per trade" />
        <Stat label="Live expectancy" value={live.count ? fmtR(live.avgR) : '—'} tone={(live.avgR ?? 0) > 0 ? 'positive' : (live.avgR ?? 0) < 0 ? 'negative' : undefined} foot={`${live.count} real trades`} />
      </div>

      <section className="panel">
        <header className="panel__head">
          <div>
            <h2 className="section-title">Evidence by source</h2>
            <p className="section-sub">Each source kept apart. Backtests and missed trades never count towards your journal, P/L or reviews.</p>
          </div>
        </header>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Source</th>
                <th className="num">Trades</th>
                <th className="num">Win rate</th>
                <th className="num">Avg R</th>
                <th className="num">Net R</th>
                <th className="num">Profit factor</th>
              </tr>
            </thead>
            <tbody>
              {evidence.sources
                .filter((e) => statuses.includes(e.status))
                .map((e) => (
                  <EvidenceRow key={e.status} label={STATUS_LABEL[e.status]} hint={STATUS_HINT[e.status]} s={e.stats} />
                ))}
              {statuses.length > 1 && <EvidenceRow label="Combined" s={evidence.combined} strong />}
            </tbody>
          </table>
        </div>
      </section>

      <div className="edge-columns">
        <section className="edge-col">
          <header className="edge-col__head">
            <span className="edge-col__dot edge-col__dot--gain" aria-hidden="true" />
            <div>
              <h2 className="section-title">What the evidence suggests</h2>
              <p className="section-sub">Rules backed by {MIN_TAG_SAMPLE}+ trades and at least 0.3R of difference.</p>
            </div>
          </header>
          {suggestions.length === 0 ? (
            <p className="edge-empty">Nothing conclusive yet. Keep tagging {active.label} trades — rules appear once a tag has {MIN_TAG_SAMPLE}+ trades behind it.</p>
          ) : (
            <ul className="strategy-rules">
              {suggestions.map((s) => (
                <li key={s.kind + s.groupKey + s.tag} className={`strategy-rule strategy-rule--${s.kind === 'require' ? 'gain' : 'loss'}`}>
                  <span className="strategy-rule__text">{s.text}</span>
                  <span className="muted small">{s.evidence}</span>
                  {s.kind !== 'require' &&
                    (focusedSources.has(sourceOf(s)) ? (
                      <span className="small num-gain"><Icon name="check" size={12} /> Focus area</span>
                    ) : (
                      <button className="link small" onClick={() => addFocus(s)}>
                        Make this a focus area <Icon name="arrowRight" size={12} />
                      </button>
                    ))}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="edge-col">
          <header className="edge-col__head">
            <span className="edge-col__dot edge-col__dot--loss" aria-hidden="true" />
            <div>
              <h2 className="section-title">What shows up in losers</h2>
              <p className="section-sub">Tags far more common in losing {active.label} trades than in winners.</p>
            </div>
          </header>
          {leaks.length === 0 ? (
            <p className="edge-empty">No tag is clearly over-represented in losers yet.</p>
          ) : (
            <ul className="strategy-leaks">
              {leaks.map((i) => (
                <li key={i.groupKey + i.tag}>
                  <span className="strategy-leaks__tag">
                    <span className={tagClass(i)}>{i.tag}</span>
                    <span className="muted small">{i.group} · {i.with.count}×</span>
                    {i.lowSample && <span className="low-sample">Low sample</span>}
                  </span>
                  <ShareBars i={i} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="panel">
        <header className="panel__head">
          <div>
            <h2 className="section-title">Tag impact</h2>
            <p className="section-sub">Every tag on {active.label}: results with it versus without it. Tags on fewer than {MIN_TAG_SAMPLE} trades are hidden until you show them.</p>
          </div>
          {groups.length > 1 && (
            <div className="segmented" role="radiogroup" aria-label="Tag group">
              <button role="radio" aria-checked={group === 'all'} className={group === 'all' ? 'is-active' : ''} onClick={() => setGroup('all')}>
                All
              </button>
              {groups.map(([key, label]) => (
                <button key={key} role="radio" aria-checked={group === key} className={group === key ? 'is-active' : ''} onClick={() => setGroup(key)}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </header>
        {inGroup.length === 0 ? (
          <p className="panel__body muted">No tags on these trades yet. Add Behaviour, Technical and Psychology tags in Notion and they'll be analysed here.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Tag</th>
                  <th className="num">Trades</th>
                  <th className="num">Win rate</th>
                  <th className="num">Avg R with</th>
                  <th className="num">Avg R without</th>
                  <th className="num">Difference</th>
                  <th className="num">In winners</th>
                  <th className="num">In losers</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((i) => (
                  <tr key={i.groupKey + i.tag} className={i.lowSample ? 'is-low-sample' : undefined}>
                    <td>
                      <span className="strategy-leaks__tag">
                        <span className={tagClass(i)}>{i.tag}</span>
                        <span className="muted small">{i.group}</span>
                        {i.lowSample && <span className="low-sample">Low sample</span>}
                      </span>
                    </td>
                    <td className="num">{i.with.count}</td>
                    <td className="num">{fmtWinRate(i.with.winRate)}</td>
                    <td className={`num ${signTone(i.with.avgR)}`}>{fmtR(i.with.avgR)}</td>
                    <td className={`num ${signTone(i.without.avgR)}`}>{i.without.count ? fmtR(i.without.avgR) : '—'}</td>
                    <td className={`num strong ${signTone(i.liftR)}`}>{i.liftR === null ? '—' : fmtR(i.liftR)}</td>
                    <td className="num">{pct(i.inWinners)}</td>
                    <td className="num">{pct(i.inLosers)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {lowCount > 0 && (
          <button className="btn btn--xs btn--ghost low-sample-toggle" onClick={() => setShowLow((v) => !v)}>
            {showLow ? 'Hide' : 'Show'} {lowCount} low-sample tag{lowCount === 1 ? '' : 's'}
          </button>
        )}
      </section>

      <section className="panel">
        <header className="panel__head">
          <div>
            <h2 className="section-title">Is the edge holding up?</h2>
            <p className="section-sub">{active.label} results over time, using the sources selected above.</p>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Group by">
            {(['quarter', 'year'] as const).map((b) => (
              <button key={b} role="radio" aria-checked={trendBy === b} className={trendBy === b ? 'is-active' : ''} onClick={() => setTrendBy(b)}>
                {b === 'quarter' ? 'Quarter' : 'Year'}
              </button>
            ))}
          </div>
        </header>
        {trend.length === 0 ? (
          <p className="panel__body muted">No dated trades yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Period</th>
                  <th className="num">Trades</th>
                  <th className="num">Win rate</th>
                  <th className="num">Avg R</th>
                  <th className="num">Net R</th>
                  <th aria-label="Average R bar" />
                </tr>
              </thead>
              <tbody>
                {trend.map((row) => {
                  const max = Math.max(0.5, ...trend.map((t) => Math.abs(t.stats.avgR ?? 0)));
                  const avg = row.stats.avgR ?? 0;
                  return (
                    <tr key={row.period}>
                      <td>{row.period}</td>
                      <td className="num">{row.stats.count}</td>
                      <td className="num">{fmtWinRate(row.stats.winRate)}</td>
                      <td className={`num ${signTone(avg)}`}>{fmtR(avg)}</td>
                      <td className={`num ${signTone(row.stats.netR)}`}>{fmtR(row.stats.netR)}</td>
                      <td className="trend-bar-cell">
                        <span className={`trend-bar trend-bar--${avg >= 0 ? 'gain' : 'loss'}`} style={{ width: `${(Math.abs(avg) / max) * 100}%` }} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function summariseCounts(xs: TradeSummary[]): number {
  return xs.reduce((a, s) => a + s.count, 0);
}
