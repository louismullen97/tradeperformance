import { useEffect, useState } from 'react';
import { updateHeading, type Forecast, type ForecastImage } from '../../domain/forecast/forecast';
import type { NewsEvent } from '../../domain/news/types';
import { DayNews } from './ForecastDialog';

type Shared = Pick<Forecast, 'date' | 'pairs' | 'day' | 'updates'> & { news?: { events?: NewsEvent[] } };

const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function Charts({ images }: { images?: ForecastImage[] }) {
  const shown = (images ?? []).filter((i) => i.url);
  if (!shown.length) return null;
  return (
    <div className="shared-fc__charts">
      {shown.map((img, i) => (
        <a key={i} href={img.url} target="_blank" rel="noreferrer">
          <img src={img.url} alt={img.name || 'Chart'} loading="lazy" />
        </a>
      ))}
    </div>
  );
}

/** A published forecast (/f/<id>.<sig>): read-only, no sign-in, and nothing from the rest of Tradelens. */
export function SharedForecast({ token }: { token: string }) {
  const [fc, setFc] = useState<Shared | null | 'gone'>(null);
  useEffect(() => {
    fetch(`/api/shared/forecast/${token}`)
      .then((r): Promise<Shared | 'gone'> => (r.ok ? r.json() : Promise.resolve('gone')))
      .then(setFc, () => setFc('gone'));
  }, [token]);
  useEffect(() => {
    if (fc && fc !== 'gone') document.title = `Forecast · ${longDate(fc.date)}`;
  }, [fc]);

  if (!fc) return <main className="shared-fc"><p className="muted">Loading forecast…</p></main>;
  if (fc === 'gone')
    return (
      <main className="shared-fc">
        <h1 className="shared-fc__title">This forecast isn't published</h1>
        <p className="muted">The link may be mistyped, or its owner has unpublished it.</p>
      </main>
    );
  const pairs = fc.pairs ?? [];
  return (
    <main className="shared-fc">
      <header className="shared-fc__head">
        <span className="shared-fc__brand">Tradelens</span>
        <h1 className="shared-fc__title">Forecast</h1>
        <p className="shared-fc__date">{longDate(fc.date)}</p>
        <DayNews date={fc.date} events={fc.news?.events ?? []} />
      </header>
      {fc.day && (fc.day.notes.trim() || fc.day.images?.length) && (
        <section className="shared-fc__card">
          <h2 className="shared-fc__pair">The day</h2>
          {fc.day.notes.trim() && <p className="forecast__plan">{fc.day.notes}</p>}
          <Charts images={fc.day.images} />
        </section>
      )}
      {fc.updates?.map((u, i) => (
        <section key={i} className="shared-fc__card">
          <h2 className="shared-fc__pair">{updateHeading(u.time)}</h2>
          {u.notes.trim() && <p className="forecast__plan">{u.notes}</p>}
          <Charts images={u.images} />
        </section>
      ))}
      {pairs.map((p, i) => (
        <section key={i} className="shared-fc__card">
          <div className="shared-fc__row">
            <h2 className="shared-fc__pair">{p.pair}</h2>
            {p.bias && <span className={`forecast__bias forecast__bias--${p.bias.toLowerCase()}`}>{p.bias}</span>}
          </div>
          <p className="muted small">{p.setups.length ? `Watching for ${p.setups.join(', ')}` : 'Any setup'}</p>
          <Charts images={p.images} />
          {p.plan && <p className="forecast__plan">{p.plan}</p>}
        </section>
      ))}
      {!pairs.length && <p className="muted">No pairs in this forecast yet.</p>}
      <footer className="shared-fc__foot muted small">Shared from Tradelens · read-only</footer>
    </main>
  );
}
