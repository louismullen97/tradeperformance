import { useEffect, useMemo, useState } from 'react';
import { hasTags, setupKey, strategySetups, strategyTrades, tagResults, tradeYears, type TagRef, type TagResult } from '../../domain/analytics/strategy';
import type { TradeRepository } from '../../domain/trades/repository';
import type { TradeStatus } from '../../domain/trades/status';
import { summarise } from '../../domain/trades/summary';
import type { StandardTrade } from '../../domain/trades/types';
import { journalLink } from '../../domain/journal/journalQuery';
import { FILTER_SEP } from '../../domain/analytics/analytics';
import { PerformanceTabs, setAnalyseMode, useAnalyseMode } from '../performance/PerformanceTabs';
import { fmtR, fmtWinRate, Icon, signTone, Stat } from '../../ui/primitives';
import { dedupeTrades } from '../../domain/trades/dedupe';

// The Analyse switch picks taken, missed or backtests; missed and backtests arrive here dressed as taken.
const TAKEN: TradeStatus[] = ['taken'];
const toneOf = (n: number | null) => ((n ?? 0) > 0 ? 'positive' : (n ?? 0) < 0 ? 'negative' : undefined);

function TagTable({ rows, onAdd, empty }: { rows: TagResult[]; onAdd: (r: TagRef) => void; empty: string }) {
  if (!rows.length) return <p className="panel__body muted">{empty}</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Tag</th>
            <th className="num">Trades</th>
            <th className="num">Win rate</th>
            <th className="num">Expectancy</th>
            <th className="num">Total R</th>
            <th aria-label="Add" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.groupKey + r.tag} className={r.lowSample ? 'is-low' : undefined}>
              <td>
                <span className="strong">{r.tag}</span> <span className="muted small">{r.group}</span>
                {r.lowSample && <span className="low-sample">Low sample</span>}
              </td>
              <td className="num">{r.stats.count}</td>
              <td className="num">{fmtWinRate(r.stats.winRate)}</td>
              <td className={`num ${signTone(r.stats.avgR)}`}>{fmtR(r.stats.avgR)}</td>
              <td className={`num ${signTone(r.stats.netR)}`}>{fmtR(r.stats.netR)}</td>
              <td className="num">
                <button className="icon-btn tag-add" onClick={() => onAdd(r)} aria-label={`Only trades with ${r.tag}`}>
                  +
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One setup's results across years, and the tags that lift or drag them. */
export function StrategyPage({ trades: repo, setup: routeSetup }: { trades: TradeRepository; setup?: string }) {
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  const [year, setYear] = useState<string | null>(null);
  const [chosen, setChosen] = useState<TagRef[]>([]);
  const sel = useAnalyseMode();
  useEffect(() => void repo.list().then((l) => setAll(dedupeTrades(l))), [repo]);

  const setups = useMemo(
    () =>
      strategySetups(all ?? [])
        .filter((s) => s.counts.taken > 0)
        .sort((a, b) => b.counts.taken - a.counts.taken || a.label.localeCompare(b.label)),
    [all],
  );
  const active = setups.find((s) => s.key === routeSetup) ?? setups[0];
  useEffect(() => setChosen([]), [active?.key]);
  const years = useMemo(() => tradeYears(all ?? []), [all]);
  const pool = useMemo(() => (active ? strategyTrades(all ?? [], { setup: active.key, statuses: TAKEN, year }) : []), [all, active, year]);
  const trades = useMemo(() => pool.filter((t) => hasTags(t, chosen)), [pool, chosen]);
  const stats = useMemo(() => summarise(trades), [trades]);
  const rows = useMemo(() => tagResults(trades).filter((r) => !chosen.some((c) => c.groupKey === r.groupKey && c.tag === r.tag)), [trades, chosen]);

  if (!all) return null;

  const header = (
    <>
      <PerformanceTabs active="setups" description="How each setup performs across years. Add tags to see which conditions make it work." />
      {setups.length > 0 && (
        <nav className="pills" aria-label="Setups">
          {setups.map((s) => (
            <a key={s.key} href={`#/strategy/${encodeURIComponent(s.key)}`} className={`pill ${s.key === active?.key ? 'is-active' : ''}`} aria-current={s.key === active?.key ? 'page' : undefined}>
              {s.label} <span className="subnav__badge">{s.counts.taken}</span>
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

  const now = stats.avgR ?? 0;
  const best = rows.filter((r) => (r.stats.avgR ?? 0) > now).slice(0, 6);
  const worst = rows.filter((r) => (r.stats.avgR ?? 0) <= now).reverse().slice(0, 6);
  const add = (r: TagRef) => setChosen((c) => [...c, { groupKey: r.groupKey, tag: r.tag }]);

  return (
    <div className="page">
      {header}

      <div className="filter-bar">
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
        {(active.counts.missed > 0 || active.counts.backtest > 0) && (
          <span className="small muted">
            {active.label} also has {[active.counts.missed && `${active.counts.missed} missed`, active.counts.backtest && `${active.counts.backtest} backtested`].filter(Boolean).join(' and ')}.{' '}
            {active.counts.missed > 0 && (
              <button className="link small" onClick={() => setAnalyseMode([...sel.modes, 'missed'], sel.tests)}>
                Include missed
              </button>
            )}{' '}
            {active.counts.backtest > 0 && (
              <button className="link small" onClick={() => setAnalyseMode([...sel.modes, 'backtest'], sel.tests)}>
                Include backtests
              </button>
            )}
          </span>
        )}
        {active.counts.taken > 0 && (
          // Every spelling of the setup ("3 Touch", "3 touch"), as the Journal filter matches any of them.
          <a className="link small filter-bar__end" href={journalLink({ dims: { setup: [...new Set((all ?? []).filter((t) => setupKey(t.setup) === active.key).map((t) => t.setup))].join(FILTER_SEP) } })}>
            View {active.counts.taken} live trade{active.counts.taken === 1 ? '' : 's'} in the Journal <Icon name="arrowRight" size={12} />
          </a>
        )}
      </div>

      <section className="panel">
        <header className="panel__head">
          <div>
            <h2 className="section-title">Performance</h2>
            <p className="section-sub">
              {active.label}
              {chosen.length ? ` with every tag below, ${trades.length} of ${pool.length} trades.` : ', every included trade. Press + on a tag to narrow it down.'}
            </p>
          </div>
          <a className="btn btn--sm btn--pill" href={`#/plan/${encodeURIComponent(active.key)}${chosen.length ? `?tags=${encodeURIComponent(chosen.map((c) => c.tag).join('|'))}` : ''}`}>
            Make it a plan
          </a>
        </header>
        <div className="metrics metrics--flat">
          <Stat label="Trades" value={stats.count} foot={`${stats.wins}W · ${stats.losses}L · ${stats.breakeven} BE`} />
          <Stat label="Win rate" value={fmtWinRate(stats.winRate)} foot="Breakevens excluded" />
          <Stat label="Expectancy" value={fmtR(stats.avgR)} tone={toneOf(stats.avgR)} foot="Average R per trade" />
          <Stat label="Total R" value={fmtR(stats.netR)} tone={toneOf(stats.netR)} foot="All included trades" />
        </div>
        {chosen.length > 0 && (
          <div className="panel__foot">
            {chosen.map((c) => (
              <button key={c.groupKey + c.tag} className="btn btn--xs filter-chip is-on" onClick={() => setChosen((x) => x.filter((y) => y !== c))} aria-label={`Remove ${c.tag}`}>
                {c.tag} <Icon name="x" size={12} />
              </button>
            ))}
            <button className="btn btn--xs btn--ghost" onClick={() => setChosen([])}>
              Clear
            </button>
          </div>
        )}
      </section>

      <section className="panel">
        <header className="panel__head">
          <div>
            <h2 className="section-title">
              <span className="dot dot--positive" aria-hidden="true" /> Best tags
            </h2>
            <p className="section-sub">Tags that lift expectancy above {fmtR(now)}. Psychology lives in Psychology.</p>
          </div>
        </header>
        <TagTable rows={best} onAdd={add} empty="No tag beats this yet." />
      </section>
      <section className="panel">
        <header className="panel__head">
          <div>
            <h2 className="section-title">
              <span className="dot dot--negative" aria-hidden="true" /> Worst tags
            </h2>
            <p className="section-sub">Tags that pull it below {fmtR(now)}. Avoiding these is part of the plan too.</p>
          </div>
        </header>
        <TagTable rows={worst} onAdd={add} empty="Nothing drags this down." />
      </section>
    </div>
  );
}
