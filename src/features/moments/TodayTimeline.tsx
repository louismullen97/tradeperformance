import { useEffect, useState } from 'react';
import type { LocalStorageRows } from '../../domain/centre/playbook';
import { momentLabel, momentsOn, momentTime, type Moment } from '../../domain/moments/moments';
import type { StandardTrade } from '../../domain/trades/types';
import { fmtR, Icon, signTone } from '../../ui/primitives';

/** Today's Moments in time order, then the trades logged today. Click a Moment to open it. */
export interface QuickAction {
  label: string;
  onClick?: () => void;
  href?: string;
  primary?: boolean;
}

export function TodayTimeline({ repo, trades, today, onOpen, onNew, quick = [] }: { repo: LocalStorageRows<Moment>; trades: StandardTrade[]; today: string; onOpen: (m: Moment) => void; onNew: () => void; quick?: QuickAction[] }) {
  const [moments, setMoments] = useState<Moment[] | null>(null);
  useEffect(() => void repo.list().then((all) => setMoments(momentsOn(all, today))), [repo, today]);
  const todays = trades.filter((t) => t.trade_date === today);
  if (!moments) return null;
  return (
    <section className="panel timeline">
      <header className="panel__head">
        <h3 className="section-title">Today</h3>
        <button className="btn btn--sm btn--ghost" onClick={onNew}>
          + Moment
        </button>
      </header>
      {moments.length === 0 && todays.length === 0 ? (
        <p className="panel__body muted">Nothing logged yet today. Log a Moment when you see a setup, take one, skip one or notice how you feel.</p>
      ) : (
        <ol className="timeline__list">
          {moments.map((m) => {
            const unreflected = (m.type === 'Avoided' || m.type === 'Watching') && !m.actingOnIt && !m.profitableResponse;
            return (
              <li key={m.id}>
                <button className={`timeline__item moment__type--${m.type.toLowerCase()}`} onClick={() => onOpen(m)}>
                  <span className="timeline__time num">{momentTime(m) ?? '—'}</span>
                  <span className="moment__dot" aria-hidden="true" />
                  <span className="timeline__type strong">{m.type}</span>
                  <span className="timeline__label">{momentLabel(m)}</span>
                  {m.emotions.length > 0 && <span className="small muted">{m.emotions.join(', ')}</span>}
                  {m.outcome ? <span className="badge">{m.outcome}</span> : unreflected && <span className="badge badge--warning">Reflect later</span>}
                  <Icon name="chevronRight" size={12} />
                </button>
              </li>
            );
          })}
          {todays.map((t) => (
            <li key={t.id}>
              <a className="timeline__item" href={`#/journal`}>
                <span className="timeline__time num">Trade</span>
                <span className="moment__dot" aria-hidden="true" />
                <span className="timeline__label">
                  {t.currency_pair} · {t.setup}
                </span>
                <span className={`num ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</span>
                <Icon name="chevronRight" size={12} />
              </a>
            </li>
          ))}
        </ol>
      )}
      {quick.length > 0 && (
        <nav className="today-quick" aria-label="Quick add">
          {quick.map((q) =>
            q.href ? (
              <a key={q.label} className={`btn ${q.primary ? 'btn--primary' : ''}`} href={q.href}>
                {q.label}
              </a>
            ) : (
              <button key={q.label} className={`btn ${q.primary ? 'btn--primary' : ''}`} onClick={q.onClick}>
                {q.label}
              </button>
            ),
          )}
        </nav>
      )}
    </section>
  );
}
