import { useEffect, useState } from 'react';
import type { LocalStorageRows } from '../../domain/centre/playbook';
import { MOMENT_TYPES, momentLabel, momentsOn, momentTime, momentTrade, parseUpdates, type Moment } from '../../domain/moments/moments';
import type { StandardTrade } from '../../domain/trades/types';
import { fmtR, Icon, signTone } from '../../ui/primitives';

/** The day's Moments for the daily review: one line each, opening into the story of how it developed. */
export function DayMoments({ repo, trades, day, onOpen, onNew }: { repo: LocalStorageRows<Moment>; trades: StandardTrade[]; day: string; onOpen: (m: Moment) => void; onNew: () => void }) {
  const [moments, setMoments] = useState<Moment[] | null>(null);
  useEffect(() => void repo.list().then((all) => setMoments(momentsOn(all, day))), [repo, day]);
  if (!moments) return null;
  const counts = MOMENT_TYPES.map((t) => [t, moments.filter((m) => m.type === t).length] as const).filter(([, n]) => n);

  return (
    <section className="panel day-moments">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Moments</h2>
          <p className="section-sub">{counts.length ? counts.map(([t, n]) => `${n} ${t.toLowerCase()}`).join(' · ') : 'What you saw, took, skipped and felt, in order.'}</p>
        </div>
        <button className="btn btn--sm" onClick={onNew}>
          + Moment
        </button>
      </header>
      {moments.length === 0 ? (
        <p className="panel__body muted">No Moments logged this day.</p>
      ) : (
        <ol className="day-moments__list">
          {moments.map((m) => {
            const updates = parseUpdates(m.updates);
            const trade = momentTrade(m, trades);
            const start = m.emotions.filter((e) => !updates.some((u) => u.emotions.includes(e)));
            const reflection = [m.actingOnIt, m.profitableResponse].filter(Boolean);
            return (
              <li key={m.id}>
                <details className={`day-moment moment__type--${m.type.toLowerCase()}`}>
                  <summary className="day-moment__row">
                    <span className="timeline__time num">{momentTime(m) ?? '—'}</span>
                    <span className="moment__dot" aria-hidden="true" />
                    <span className="timeline__type strong">{m.type}</span>
                    <span className="timeline__label">{momentLabel(m)}</span>
                    {m.outcome && <span className="badge">{m.outcome}</span>}
                    {trade && <span className={`num small ${signTone(trade.result_r)}`}>{fmtR(trade.result_r)}</span>}
                    <Icon name="chevronDown" size={12} className="day-moment__chevron" />
                  </summary>
                  <div className="day-moment__body">
                    <ol className="moment__thread">
                      <li>
                        <span className="moment__when num">{momentTime(m) ?? 'Start'}</span>
                        <span>
                          {start.length > 0 && <span className="moment__feel">{start.join(', ')}</span>}
                          {m.thoughts ?? <span className="muted">Logged as {m.type}.</span>}
                        </span>
                      </li>
                      {updates.map((u, i) => (
                        <li key={i}>
                          <span className="moment__when num">{u.time}</span>
                          <span>
                            {u.emotions.length > 0 && <span className="moment__feel">{u.emotions.join(', ')}</span>}
                            {u.text}
                          </span>
                        </li>
                      ))}
                    </ol>
                    {reflection.length > 0 && (
                      <p className="day-moment__reflect small">
                        <span className="label">Reflection</span> {reflection.join(' · ')}
                      </p>
                    )}
                    <div className="day-moment__foot">
                      <span className="small muted">{trade ? `Became ${trade.currency_pair} · ${trade.setup}` : m.type === 'Took' ? 'Not linked to a trade yet' : ''}</span>
                      <button className="btn btn--sm btn--ghost" onClick={() => onOpen(m)}>
                        Open Moment
                      </button>
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
