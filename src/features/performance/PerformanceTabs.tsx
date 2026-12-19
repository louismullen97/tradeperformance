import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { TradeRepository } from '../../domain/trades/repository';
import { backtestOnly, tradeStatus, type TradeStatus } from '../../domain/trades/status';
import { dedupeTrades } from '../../domain/trades/dedupe';
import { HQ_RATING, isHQ } from '../../domain/trades/hq';
import type { StandardTrade } from '../../domain/trades/types';
import { testQuery, type StrategyTest } from '../../domain/tests/tests';
import { filterTrades } from '../../domain/journal/journalQuery';
import { loadLabProjects } from '../../domain/lab/projects';
import { PageHeader } from '../../ui/PageHeader';

export type PerformanceSub = 'overview' | 'tags';
export type AnalyseTab = PerformanceSub | 'setups' | 'psychology' | 'flow';

/** Analyse groups Performance, Strategy (setups) and Psychology under one set of tabs. */
const TABS = [
  { key: 'overview', label: 'Overview', href: '#/performance' },
  { key: 'setups', label: 'Setups', href: '#/strategy' },
  { key: 'tags', label: 'Tags', href: '#/performance/tags' },
  { key: 'psychology', label: 'Psychology', href: '#/psychology' },
  { key: 'flow', label: 'Flow', href: '#/psychology/flow' },
];

// Analyse taken, missed and backtested trades, alone or together; remembered between visits.
export type AnalyseMode = TradeStatus;
export interface AnalyseSelection {
  modes: AnalyseMode[];
  /** Lab projects (their database ids; older test ids still work) to include; empty means every Lab trade. */
  tests: string[];
  /** Only high-quality trades (see isHQ). */
  hq?: boolean;
}
const MODES: { key: AnalyseMode; label: string }[] = [
  { key: 'taken', label: 'Taken' },
  { key: 'missed', label: 'Missed' },
  { key: 'backtest', label: 'Lab' },
];
const TYPE_LABEL: Record<AnalyseMode, string> = { taken: 'Taken', missed: 'Missed', backtest: 'Backtest' };
const KEY = 'tradelens.analyse.v1';
const EVENT = 'tradelens:analyse';
const TAKEN: AnalyseSelection = { modes: ['taken'], tests: [] };
/** Reads the saved choice; the old single value ("missed") still works. */
export function parseSelection(raw: string | null): AnalyseSelection {
  if (raw === 'missed' || raw === 'backtest') return { modes: [raw], tests: [] };
  try {
    const v = JSON.parse(raw ?? '');
    const modes = MODES.map((m) => m.key).filter((k) => Array.isArray(v?.modes) && v.modes.includes(k));
    return modes.length ? { modes, tests: Array.isArray(v.tests) ? v.tests.filter((t: unknown) => typeof t === 'string') : [], ...(v.hq === true && { hq: true }) } : TAKEN;
  } catch {
    return TAKEN;
  }
}
const readSelection = (): AnalyseSelection => {
  try {
    return parseSelection(localStorage.getItem(KEY));
  } catch {
    return TAKEN;
  }
};
/** Which trades Analyse reads; `tests` narrows the backtests to those projects (empty = all). */
export function setAnalyseMode(modes: AnalyseMode[], tests: string[] = [], hq = readSelection().hq) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ modes: modes.length ? modes : ['taken'], tests, hq }));
  } catch {
    /* optional */
  }
  dispatchEvent(new Event(EVENT));
}
export function useAnalyseMode() {
  const [sel, set] = useState(readSelection);
  useEffect(() => {
    const on = () => set(readSelection());
    addEventListener(EVENT, on);
    return () => removeEventListener(EVENT, on);
  }, []);
  return sel;
}
export const selectionKey = (s: AnalyseSelection) => `${s.modes.join('+')}:${s.tests.join('+')}:${s.hq ? 'hq' : ''}`;

// Trades per mode for the switch labels; App counts them from the full list.
let counts: Partial<Record<AnalyseMode, number>> = {};
const listeners = new Set<() => void>();
export function setAnalyseCounts(c: Record<AnalyseMode, number>) {
  counts = c;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/**
 * The chosen kinds of trade, dressed as taken so every Analyse page reads them alike. Each keeps
 * its kind as "Trade type" (analysed_as), so a breakdown by it compares backtests with taken trades.
 */
export function analysedTrades(all: StandardTrade[], sel: AnalyseSelection, tests: StrategyTest[]): StandardTrade[] {
  const chosen = tests.filter((t) => sel.tests.includes(t.id));
  const inTests = new Set(chosen.flatMap((t) => filterTrades(backtestOnly(all), testQuery(t.filter)).map((x) => x.id)));
  const picked = (t: StandardTrade) => !sel.tests.length || inTests.has(t.id) || sel.tests.includes(t.source.datasetId);
  return dedupeTrades(all)
    .filter((t) => {
      const s = tradeStatus(t);
      return s !== 'open' && sel.modes.includes(s) && (s !== 'backtest' || picked(t)) && (!sel.hq || isHQ(t));
    })
    .map((t) => ({ ...t, optional: { ...t.optional, trade_status: null, analysed_as: TYPE_LABEL[tradeStatus(t) as AnalyseMode] } }));
}

export function analysedView(repo: TradeRepository, sel: AnalyseSelection, tests: { list(): Promise<StrategyTest[]> }): TradeRepository {
  // Taken alone reads the journal as it is (Psychology still compares the missed trades in it).
  if (sel.modes.length === 1 && sel.modes[0] === 'taken' && !sel.hq) return repo;
  const list = async () => analysedTrades(await repo.list(), sel, await tests.list());
  return { list, count: async () => (await list()).length, upsertMany: (t) => repo.upsertMany(t), removeDataset: (id) => repo.removeDataset(id), remove: (id) => repo.remove(id) };
}

function describe(sel: AnalyseSelection): string | undefined {
  if (sel.hq) return `Only HQ trades: rated ${HQ_RATING}+ and not graded Invalid.`;
  if (sel.modes.length === 1 && sel.modes[0] === 'taken') return undefined;
  const names = sel.modes.map((m) => ({ taken: 'taken trades', missed: 'missed trades', backtest: 'Lab tests' })[m]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return names.length > 1
    ? `Your ${list} together. Break them down by Trade type to compare them.`
    : `Your ${list}, analysed as if you had taken them.`;
}

export function PerformanceTabs({ active, description, actions }: { active: AnalyseTab; description?: ReactNode; actions?: ReactNode }) {
  const sel = useAnalyseMode();
  const n = useSyncExternalStore(subscribe, () => counts);
  const projects = useMemo(() => (sel.modes.includes('backtest') ? loadLabProjects() : []), [sel.modes]);
  // At least one kind stays on.
  const toggle = (m: AnalyseMode) => setAnalyseMode(sel.modes.includes(m) ? sel.modes.filter((x) => x !== m) : MODES.map((x) => x.key).filter((k) => k === m || sel.modes.includes(k)), sel.tests);
  const toggleTest = (id: string) => setAnalyseMode(sel.modes, sel.tests.includes(id) ? sel.tests.filter((x) => x !== id) : [...sel.tests, id]);
  return (
    <>
      <PageHeader
        title="Analyse"
        className="page-header--analyse"
        description={describe(sel) ?? description ?? 'How your trades perform across setups, tags and conditions.'}
        tabs={TABS}
        activeTab={active}
        actions={
          <>
            {actions}
            <div className="pills" role="group" aria-label="Trades to analyse (choose one or more)">
              {MODES.map((m) => {
                const on = sel.modes.includes(m.key);
                return (
                  <button key={m.key} className={`pill ${on ? 'is-active' : ''}`} aria-pressed={on} disabled={on && sel.modes.length === 1} onClick={() => toggle(m.key)}>
                    {m.label}
                    {n[m.key] !== undefined && <span className="small"> {n[m.key]}</span>}
                  </button>
                );
              })}
            </div>
            <button className={`pill ${sel.hq ? 'is-active' : ''}`} aria-pressed={!!sel.hq} title={`Only trades rated ${HQ_RATING}+ and not graded Invalid`} onClick={() => setAnalyseMode(sel.modes, sel.tests, !sel.hq)}>
              HQ only
            </button>
          </>
        }
      />
      {projects.length > 1 && (
        <div className="analyse-tests" role="group" aria-label="Lab projects">
          <span className="small muted">Lab trades from</span>
          <button className={`pill ${sel.tests.length === 0 ? 'is-active' : ''}`} aria-pressed={sel.tests.length === 0} onClick={() => setAnalyseMode(sel.modes, [])}>
            All projects
          </button>
          {projects.map((p) => (
            <button key={p.datasetId} className={`pill ${sel.tests.includes(p.datasetId) ? 'is-active' : ''}`} aria-pressed={sel.tests.includes(p.datasetId)} onClick={() => toggleTest(p.datasetId)}>
              {p.name}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
