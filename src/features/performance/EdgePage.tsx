import { useEffect, useMemo, useState } from 'react';
import { setupKey, setupTrend, strategySetups } from '../../domain/analytics/strategy';
import type { TradeRepository } from '../../domain/trades/repository';
import { takenOnly } from '../../domain/trades/status';
import type { StandardTrade } from '../../domain/trades/types';
import { fmtR, fmtWinRate, signTone } from '../../ui/primitives';
import { PerformanceTabs } from './PerformanceTabs';

/** Is the edge holding up? Results by quarter or year, for every setup or one. */
export function EdgePage({ trades: repo }: { trades: TradeRepository }) {
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  const [setup, setSetup] = useState('');
  const [by, setBy] = useState<'quarter' | 'year'>('quarter');
  useEffect(() => void repo.list().then((l) => setAll(takenOnly(l))), [repo]);

  const setups = useMemo(() => strategySetups(all ?? []), [all]);
  const trend = useMemo(() => setupTrend((all ?? []).filter((t) => !setup || setupKey(t.setup ?? '') === setup), by), [all, setup, by]);

  if (!all) return null;
  const max = Math.max(0.5, ...trend.map((t) => Math.abs(t.stats.avgR ?? 0)));

  return (
    <div className="page">
      <PerformanceTabs active="edge" description="Is your edge holding up? Results by quarter or year, for every setup or one at a time." />

      <div className="filter-bar">
        <nav className="pills" aria-label="Setups">
          {[{ key: '', label: 'All setups' }, ...setups].map((s) => (
            <button key={s.key} className={`pill ${setup === s.key ? 'is-active' : ''}`} aria-pressed={setup === s.key} onClick={() => setSetup(s.key)}>
              {s.label}
            </button>
          ))}
        </nav>
        <div className="segmented filter-bar__end" role="radiogroup" aria-label="Group by">
          {(['quarter', 'year'] as const).map((b) => (
            <button key={b} role="radio" aria-checked={by === b} className={by === b ? 'is-active' : ''} onClick={() => setBy(b)}>
              {b === 'quarter' ? 'Quarter' : 'Year'}
            </button>
          ))}
        </div>
      </div>

      <section className="panel">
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
