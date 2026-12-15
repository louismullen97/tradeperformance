import { useEffect, useState } from 'react';
import type { NewsEvent } from '../../domain/news/types';
import type { SharedDay, SharedTrade } from '../../domain/review/sharedDay';
import { fmtR } from '../../ui/primitives';
import { DayNews } from '../forecast/ForecastDialog';

type Loaded = SharedDay & { news?: { events?: NewsEvent[] } };
const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const tone = (r: number) => (r > 0 ? 'num-gain' : r < 0 ? 'num-loss' : '');
const OUTCOME = { taken: 'Taken', missed: 'Missed', avoided: 'Avoided', none: 'No setup' } as const;

function Bias({ v }: { v: string | null }) {
  return v ? <span className={`forecast__bias forecast__bias--${v.toLowerCase()}`}>{v}</span> : null;
}
function TradeRow({ t, extra }: { t: SharedTrade | (Omit<SharedTrade, 'pageId' | 'images'> & { images?: undefined }); extra?: string | null }) {
  return (
    <div className="shared-day__row">
      <div className="shared-fc__row">
        <span className="strong">{t.pair}</span>
        <Bias v={t.direction} />
        <span className="muted small">{extra ?? t.detail}</span>
        <span className={`shared-day__r ${tone(t.r)}`}>{fmtR(t.r)}</span>
      </div>
      {!!t.images?.length && (
        <div className="shared-fc__charts">
          {t.images.map((img, i) => (
            <a key={i} href={img.url} target="_blank" rel="noreferrer">
              <img src={img.url} alt={img.name || 'Chart'} loading="lazy" />
            </a>
          ))}
        </div>
      )}
      {t.notes && <p className="forecast__plan">{t.notes}</p>}
    </div>
  );
}
function Tags({ label, list, kind }: { label: string; list: string[]; kind: string }) {
  if (!list.length) return null;
  return (
    <div>
      <span className="label">{label}</span>
      <div className="shared-day__tags">
        {list.map((x) => (
          <span key={x} className={`shared-day__tag shared-day__tag--${kind}`}>{x}</span>
        ))}
      </div>
    </div>
  );
}

/** A published daily review (/d/<token>): read-only, no sign-in, only what was chosen when it was published. */
export function SharedDayPage({ token }: { token: string }) {
  const [day, setDay] = useState<Loaded | null | 'gone'>(null);
  useEffect(() => {
    fetch(`/api/shared/day/${token}`)
      .then((r): Promise<Loaded | 'gone'> => (r.ok ? r.json() : Promise.resolve('gone')))
      .then(setDay, () => setDay('gone'));
  }, [token]);
  useEffect(() => {
    if (day && day !== 'gone') document.title = `Daily review · ${longDate(day.date)}`;
  }, [day]);

  if (!day) return <main className="shared-fc"><p className="muted">Loading review…</p></main>;
  if (day === 'gone')
    return (
      <main className="shared-fc">
        <h1 className="shared-fc__title">This review isn't published</h1>
        <p className="muted">The link may be mistyped, or its owner has unpublished it.</p>
      </main>
    );
  const notes = day.notes && [
    ['Lesson', day.notes.lesson],
    ['Observations', day.notes.observations],
    ['Decisions', day.notes.decisions],
  ].filter((x): x is [string, string] => !!x[1]?.trim());
  return (
    <main className="shared-fc">
      <header className="shared-fc__head">
        <span className="shared-fc__brand">Tradelens</span>
        <h1 className="shared-fc__title">Daily review</h1>
        <p className="shared-fc__date">{longDate(day.date)}</p>
      </header>
      <div className="shared-day__scores">
        <div><span className="label">Net</span><b className={tone(day.netR)}>{day.count ? fmtR(day.netR) : '—'}</b></div>
        <div><span className="label">Trades</span><b>{day.count}</b>{day.count > 0 && <span className="muted"> · {day.won} won</span>}</div>
        {day.performanceScore !== null && <div><span className="label">Performance</span><b>{day.performanceScore}</b><span className="muted">/10</span></div>}
        {day.flowScore !== null && <div><span className="label">Flow</span><b>{day.flowScore}</b><span className="muted">/10</span></div>}
      </div>
      <DayNews date={day.date} events={day.news?.events ?? []} />
      {day.forecast.length > 0 && (
        <section className="shared-fc__card">
          <h2 className="shared-fc__pair">Forecast vs what happened</h2>
          {day.forecast.map((p, i) => (
            <div key={i} className="shared-fc__row shared-day__row">
              <span className="strong">{p.pair}</span>
              <Bias v={p.bias} />
              <span className="muted small">{p.setups.join(', ') || 'Any setup'}</span>
              {p.outcome && (
                <span className={`forecast__outcome forecast__outcome--${p.outcome.kind}`}>
                  {OUTCOME[p.outcome.kind]}
                  {'r' in p.outcome ? ` ${fmtR(p.outcome.r)}` : ''}
                </span>
              )}
            </div>
          ))}
        </section>
      )}
      {!!day.trades?.length && (
        <section className="shared-fc__card">
          <h2 className="shared-fc__pair">Trades</h2>
          {day.trades.map((t, i) => <TradeRow key={i} t={t} />)}
        </section>
      )}
      {!!day.missed?.length && (
        <section className="shared-fc__card">
          <h2 className="shared-fc__pair">Missed</h2>
          {day.missed.map((t, i) => <TradeRow key={i} t={t} extra={t.reason ?? t.detail} />)}
        </section>
      )}
      {day.psych && day.psych.wins.length + day.psych.mistakes.length + day.psych.emotions.length > 0 && (
        <section className="shared-fc__card">
          <h2 className="shared-fc__pair">How it went</h2>
          <div className="shared-day__psych">
            <Tags label="Wins" list={day.psych.wins} kind="win" />
            <Tags label="Mistakes" list={day.psych.mistakes} kind="mistake" />
            <Tags label="Emotions" list={day.psych.emotions} kind="feeling" />
          </div>
        </section>
      )}
      {notes && notes.length > 0 && (
        <section className="shared-fc__card">
          {notes.map(([label, text]) => (
            <div key={label}>
              <h2 className="shared-fc__pair">{label}</h2>
              <p className="forecast__plan">{text}</p>
            </div>
          ))}
        </section>
      )}
      <footer className="shared-fc__foot muted small">Shared from Tradelens · read-only · not financial advice</footer>
    </main>
  );
}
