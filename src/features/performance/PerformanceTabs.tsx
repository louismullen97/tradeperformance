import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { TradeRepository } from '../../domain/trades/repository';
import { missedOnly } from '../../domain/trades/status';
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

// Analyse either your taken trades or your missed ones; remembered between visits.
const KEY = 'tradelens.analyse.v1';
const EVENT = 'tradelens:analyse';
const readMissed = () => {
  try {
    return localStorage.getItem(KEY) === 'missed';
  } catch {
    return false;
  }
};
export function setMissed(missed: boolean) {
  try {
    localStorage.setItem(KEY, missed ? 'missed' : 'taken');
  } catch {
    /* optional */
  }
  dispatchEvent(new Event(EVENT));
}
export function useAnalyseMissed() {
  const [missed, set] = useState(readMissed);
  useEffect(() => {
    const on = () => set(readMissed());
    addEventListener(EVENT, on);
    return () => removeEventListener(EVENT, on);
  }, []);
  return missed;
}

// Trades per mode for the switch labels; App counts them from the full list.
let counts: { taken?: number; missed?: number } = {};
const listeners = new Set<() => void>();
export function setAnalyseCounts(c: { taken: number; missed: number }) {
  counts = c;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/** Missed trades dressed as taken, so every Analyse page reads them as if you'd taken them. */
export function missedView(repo: TradeRepository): TradeRepository {
  const list = async () => missedOnly(await repo.list()).map((t) => ({ ...t, optional: { ...t.optional, trade_status: null } }));
  return { list, count: async () => (await list()).length, upsertMany: (t) => repo.upsertMany(t), removeDataset: (id) => repo.removeDataset(id), remove: (id) => repo.remove(id) };
}

export function PerformanceTabs({ active, description, actions }: { active: AnalyseTab; description?: ReactNode; actions?: ReactNode }) {
  const missed = useAnalyseMissed();
  const n = useSyncExternalStore(subscribe, () => counts);
  return (
    <PageHeader
      title="Analyse"
      className="page-header--analyse"
      description={missed ? 'Your missed trades, analysed as if you had taken them.' : (description ?? 'How your trades perform across setups, tags and conditions.')}
      tabs={TABS}
      activeTab={active}
      actions={
        <>
          {actions}
          <div className="segmented" role="group" aria-label="Trades to analyse">
            <button className={missed ? '' : 'is-active'} aria-pressed={!missed} onClick={() => setMissed(false)}>
              Taken{n.taken !== undefined && <span className="small"> {n.taken}</span>}
            </button>
            <button className={missed ? 'is-active' : ''} aria-pressed={missed} onClick={() => setMissed(true)}>
              Missed{n.missed !== undefined && <span className="small"> {n.missed}</span>}
            </button>
          </div>
        </>
      }
    />
  );
}
