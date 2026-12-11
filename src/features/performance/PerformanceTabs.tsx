import { useEffect, useState, type ReactNode } from 'react';
import type { TradeRepository } from '../../domain/trades/repository';
import { missedOnly } from '../../domain/trades/status';
import { PageHeader } from '../../ui/PageHeader';

export type PerformanceSub = 'overview' | 'tags' | 'edge';
export type AnalyseTab = PerformanceSub | 'setups' | 'psychology' | 'flow' | 'plan';

/** Analyse groups Performance, Strategy (setups) and Psychology under one set of tabs. */
const TABS = [
  { key: 'overview', label: 'Overview', href: '#/performance' },
  { key: 'setups', label: 'Setups', href: '#/strategy' },
  { key: 'tags', label: 'Tags', href: '#/performance/tags' },
  { key: 'psychology', label: 'Psychology', href: '#/psychology' },
  { key: 'flow', label: 'Flow', href: '#/psychology/flow' },
  { key: 'edge', label: 'Edge over time', href: '#/performance/edge' },
  { key: 'plan', label: 'Trading plan', href: '#/plan' },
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
function setMissed(missed: boolean) {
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

/** Missed trades dressed as taken, so every Analyse page reads them as if you'd taken them. */
export function missedView(repo: TradeRepository): TradeRepository {
  const list = async () => missedOnly(await repo.list()).map((t) => ({ ...t, optional: { ...t.optional, trade_status: null } }));
  return { list, count: async () => (await list()).length, upsertMany: (t) => repo.upsertMany(t), removeDataset: (id) => repo.removeDataset(id) };
}

export function PerformanceTabs({ active, description, actions }: { active: AnalyseTab; description?: ReactNode; actions?: ReactNode }) {
  // The trading plan always pools every source, so the Taken / Missed switch doesn't apply there.
  const missed = useAnalyseMissed() && active !== 'plan';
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
          {active !== 'plan' && <div className="segmented" role="group" aria-label="Trades to analyse">
            <button className={missed ? '' : 'is-active'} aria-pressed={!missed} onClick={() => setMissed(false)}>
              Taken
            </button>
            <button className={missed ? 'is-active' : ''} aria-pressed={missed} onClick={() => setMissed(true)}>
              Missed
            </button>
          </div>}
        </>
      }
    />
  );
}
