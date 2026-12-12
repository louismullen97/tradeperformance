import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { TradeRepository } from '../../domain/trades/repository';
import { backtestOnly, missedOnly } from '../../domain/trades/status';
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

// Analyse your taken, missed or backtested trades; remembered between visits.
export type AnalyseMode = 'taken' | 'missed' | 'backtest';
const MODES: { key: AnalyseMode; label: string }[] = [
  { key: 'taken', label: 'Taken' },
  { key: 'missed', label: 'Missed' },
  { key: 'backtest', label: 'Backtests' },
];
const KEY = 'tradelens.analyse.v1';
const EVENT = 'tradelens:analyse';
const readMode = (): AnalyseMode => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'missed' || v === 'backtest' ? v : 'taken';
  } catch {
    return 'taken';
  }
};
export function setAnalyseMode(mode: AnalyseMode) {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* optional */
  }
  dispatchEvent(new Event(EVENT));
}
export function useAnalyseMode() {
  const [mode, set] = useState(readMode);
  useEffect(() => {
    const on = () => set(readMode());
    addEventListener(EVENT, on);
    return () => removeEventListener(EVENT, on);
  }, []);
  return mode;
}

// Trades per mode for the switch labels; App counts them from the full list.
let counts: Partial<Record<AnalyseMode, number>> = {};
const listeners = new Set<() => void>();
export function setAnalyseCounts(c: Record<AnalyseMode, number>) {
  counts = c;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/** Missed trades or backtests dressed as taken, so every Analyse page reads them as if you'd taken them. */
export function analysedView(repo: TradeRepository, mode: AnalyseMode): TradeRepository {
  if (mode === 'taken') return repo;
  const pick = mode === 'missed' ? missedOnly : backtestOnly;
  const list = async () => pick(await repo.list()).map((t) => ({ ...t, optional: { ...t.optional, trade_status: null } }));
  return { list, count: async () => (await list()).length, upsertMany: (t) => repo.upsertMany(t), removeDataset: (id) => repo.removeDataset(id), remove: (id) => repo.remove(id) };
}

const DESCRIPTION: Partial<Record<AnalyseMode, string>> = {
  missed: 'Your missed trades, analysed as if you had taken them.',
  backtest: 'Your backtests, analysed as if you had taken them.',
};

export function PerformanceTabs({ active, description, actions }: { active: AnalyseTab; description?: ReactNode; actions?: ReactNode }) {
  const mode = useAnalyseMode();
  const n = useSyncExternalStore(subscribe, () => counts);
  return (
    <PageHeader
      title="Analyse"
      className="page-header--analyse"
      description={DESCRIPTION[mode] ?? description ?? 'How your trades perform across setups, tags and conditions.'}
      tabs={TABS}
      activeTab={active}
      actions={
        <>
          {actions}
          <div className="segmented" role="group" aria-label="Trades to analyse">
            {MODES.map((m) => (
              <button key={m.key} className={mode === m.key ? 'is-active' : ''} aria-pressed={mode === m.key} onClick={() => setAnalyseMode(m.key)}>
                {m.label}
                {n[m.key] !== undefined && <span className="small"> {n[m.key]}</span>}
              </button>
            ))}
          </div>
        </>
      }
    />
  );
}
