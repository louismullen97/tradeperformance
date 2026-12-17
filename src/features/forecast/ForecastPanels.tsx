import { useEffect, useState, type ReactNode } from 'react';
import { performance } from '../../domain/analytics/analytics';
import { pairOutcome, type Forecast, type ForecastPair, type ForecastWeek, type PairOutcome } from '../../domain/forecast/forecast';
import type { Moment } from '../../domain/moments/moments';
import type { StandardTrade } from '../../domain/trades/types';
import { plainError } from '../../domain/plainError';
import { fmtR, fmtWinRate, Icon } from '../../ui/primitives';
import type { ForecastAccess } from './ForecastDialog';

const todayIso = () => new Date().toLocaleDateString('en-CA');

/** Forecasts (with their pairs) dated from..to; an empty list when forecasts aren't available. */
export function useForecasts(access: ForecastAccess | undefined, from: string, to: string) {
  const [list, setList] = useState<Forecast[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!access || !from) return setList([]);
    let live = true;
    access.store.list(from, to, true).then(
      (l) => live && setList(l),
      (e) => live && (setList([]), setError(e instanceof Error ? e.message : String(e))),
    );
    return () => {
      live = false;
    };
  }, [access?.store, access?.version, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  return { list, error };
}

const OUTCOME_LABEL = { taken: 'Taken', missed: 'Missed', avoided: 'Avoided', none: 'No setup' } as const;
const outcomeText = (o: PairOutcome) => (o.kind === 'taken' || o.kind === 'missed' ? `${OUTCOME_LABEL[o.kind]} ${fmtR(o.r)}` : OUTCOME_LABEL[o.kind]);

/** The day's forecast, each pair with what came of it, worked out from your trades and Moments. */
export function DayForecast({ access, date, trades, moments, review }: {
  access: ForecastAccess;
  date: string;
  trades: StandardTrade[];
  moments: Moment[];
  /** The daily review's notes under each pair: what you forecast, then what happened. */
  review?: (pair: ForecastPair, outcome: PairOutcome | null) => ReactNode;
}) {
  const { list, error } = useForecasts(access, date, date);
  if (!list) return null;
  const fc = list[0];
  const pairs = fc?.pairs ?? [];
  const future = date >= todayIso();
  if (!pairs.length && !future && !error) return null; // Nothing forecast on a past day: no empty panel.
  return (
    <section className="panel forecast-panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">
            Forecast
          </h2>
          <p className="section-sub">{pairs.length ? `${pairs.length} pair${pairs.length === 1 ? '' : 's'} on watch` : 'Plan the pairs and setups you are waiting for.'}</p>
        </div>
        {future && (
          <button className="btn btn--sm" onClick={() => access.open(date)}>
            + Forecast
          </button>
        )}
      </header>
      {error && <p className="panel__body muted small">{error}</p>}
      {fc && pairs.length > 0 && access.store.share && <ShareForecast key={fc.id} share={(on) => access.store.share!(date, on)} published={!!fc.published} />}
      {pairs.length > 0 && (
        <ul className="forecast-list">
          {pairs.map((p, i) => {
            const o = date > todayIso() ? null : pairOutcome(p, date, trades, moments);
            return (
              <li key={i}>
                <details>
                  <summary className="forecast-list__row">
                    <span className="strong">{p.pair}</span>
                    {p.bias && <span className={`forecast__bias forecast__bias--${p.bias.toLowerCase()}`}>{p.bias}</span>}
                    <span className="muted small forecast-list__setups">{p.setups.join(', ') || 'Any setup'}</span>
                    {o && <span className={`forecast__outcome forecast__outcome--${o.kind}`}>{outcomeText(o)}</span>}
                  </summary>
                  {p.plan ? <p className="forecast__plan">{p.plan}</p> : <p className="muted small">No plan written.</p>}
                  {p.images?.length ? (
                    <div className="forecast-list__shots">
                      {p.images.map((img) => <img key={img.url} src={img.url} alt={img.name ?? `${p.pair} forecast chart`} loading="lazy" />)}
                    </div>
                  ) : !!p.charts && <p className="muted small">{p.charts} chart{p.charts === 1 ? '' : 's'} in Notion</p>}
                  {review?.(p, o)}
                </details>
              </li>
            );
          })}
        </ul>
      )}
      {fc?.url && (
        <a className="link small forecast-panel__link" href={fc.url} target="_blank" rel="noreferrer">
          Open in Notion <Icon name="arrowRight" size={12} />
        </a>
      )}
    </section>
  );
}

/** Publish to web: a long link anyone can open to see just this forecast, until you unpublish it. */
export function ShareForecast({ share, published, onChange, what = 'forecast', children }: {
  /** Publishes (on) or unpublishes; returns the link's path while published. Publishing again updates it. */
  share: (on: boolean) => Promise<{ path?: string }>;
  published: boolean;
  onChange?: (on: boolean) => void;
  what?: string;
  /** Choices shown above the buttons, e.g. which sections visitors see. */
  children?: ReactNode;
}) {
  const [on, setOn] = useState(published);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const run = async (next: boolean) => {
    setBusy(true);
    setNote(null);
    try {
      const { path } = await share(next);
      const url = path ? location.origin + path : null;
      setOn(next);
      onChange?.(next);
      setLink(url);
      if (url) setNote(await navigator.clipboard.writeText(url).then(() => 'Link copied', () => null));
    } catch (e) {
      setNote(plainError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`forecast-share ${on ? 'forecast-share--on' : ''}`}>
      {children}
      {on ? (
        <>
          <span className="forecast-share__state">
            <span className="forecast-share__dot" aria-hidden="true" /> Published · anyone with the link can view
          </span>
          {link && <input className="input input--sm forecast-share__link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Share link" />}
          <span className="forecast-share__actions">
            <button className="btn btn--sm" disabled={busy} onClick={() => void run(true)}>
              {link ? 'Copy again' : 'Copy link'}
            </button>
            {link && (
              <a className="btn btn--sm btn--ghost" href={link} target="_blank" rel="noreferrer">
                Open
              </a>
            )}
            <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => void run(false)}>
              Unpublish
            </button>
          </span>
        </>
      ) : (
        <>
          <span className="muted small">Share a read-only page of this {what}.</span>
          <button className="btn btn--sm" disabled={busy} onClick={() => void run(true)}>
            <Icon name="send" size={14} /> {busy ? 'Publishing…' : 'Publish'}
          </button>
        </>
      )}
      {note && <span className="muted small forecast-share__note" role="status">{note}</span>}
    </div>
  );
}

/** The Publish button for a window's title bar; the link and its actions open under it. */
export function ShareButton({ share, published, what, children }: { share: (on: boolean) => Promise<{ path?: string }>; published: boolean; what?: string; children?: ReactNode }) {
  const [on, setOn] = useState(published);
  const [show, setShow] = useState(false);
  return (
    <span className="share-menu">
      <button className={`btn btn--sm ${on ? '' : 'btn--primary'}`} aria-expanded={show} onClick={() => setShow((v) => !v)}>
        {on ? <span className="forecast-share__dot" aria-hidden="true" /> : <Icon name="send" size={14} />} {on ? 'Published' : 'Publish'}
      </button>
      {show && (
        <div className="share-menu__pop">
          <ShareForecast share={share} published={on} onChange={setOn} what={what}>
            {children}
          </ShareForecast>
        </div>
      )}
    </span>
  );
}

/** Forecast against what you did over a period: taken, missed and avoided by setup, and trades inside vs outside the forecast. */
export function PeriodForecast({ w, error }: { w: ForecastWeek | null; error?: string | null }) {
  if (!w || (!w.forecast && !error)) return null;
  const pct = (n: number, of: number) => `${of ? (n / of) * 100 : 0}%`;
  const side = (label: string, list: StandardTrade[]) => {
    const p = performance(list);
    return (
      <div>
        <dt>{label}</dt>
        <dd>
          {p.count} trade{p.count === 1 ? '' : 's'}
          {p.count > 0 && (
            <span className="muted small">
              {' '}
              · {fmtWinRate(p.winRate)} won · avg {fmtR(p.avgR)} · <span className={p.netR >= 0 ? 'num-gain' : 'num-loss'}>{fmtR(p.netR)}</span>
            </span>
          )}
        </dd>
      </div>
    );
  };
  return (
    <section className="panel forecast-panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">
            Forecast vs what you did
          </h2>
          <p className="section-sub">
            {w.forecast} pair{w.forecast === 1 ? '' : 's'} forecast over {w.days} day{w.days === 1 ? '' : 's'}
          </p>
        </div>
      </header>
      {error && <p className="panel__body muted small">{error}</p>}
      {w.forecast > 0 && (
        <div className="panel__body forecast-week">
          <dl className="forecast-week__totals">
            <div>
              <dt>Taken</dt>
              <dd>
                {w.taken.count} <span className="muted small">{fmtR(w.taken.r)}</span>
              </dd>
            </div>
            <div>
              <dt>Missed</dt>
              <dd>
                {w.missed.count} <span className="muted small">{fmtR(w.missed.r)}</span>
              </dd>
            </div>
            <div>
              <dt>Avoided</dt>
              <dd>{w.avoided}</dd>
            </div>
            <div>
              <dt>No setup</dt>
              <dd>{w.forecast - w.taken.count - w.missed.count - w.avoided}</dd>
            </div>
          </dl>
          <ul className="forecast-week__setups">
            {w.bySetup.map((r) => (
              <li key={r.setup}>
                <span className="forecast-week__name">
                  <span className="strong">{r.setup}</span>
                  <span className="muted small">
                    {r.forecast} forecast · {r.taken} taken · {r.missed} missed · {r.avoided} avoided
                  </span>
                </span>
                <span className="forecast-week__bar" role="img" aria-label={`${r.setup}: ${r.taken} taken, ${r.missed} missed, ${r.avoided} avoided of ${r.forecast} forecast`}>
                  <span className="forecast__outcome--taken" style={{ width: pct(r.taken, r.forecast) }} />
                  <span className="forecast__outcome--missed" style={{ width: pct(r.missed, r.forecast) }} />
                  <span className="forecast__outcome--avoided" style={{ width: pct(r.avoided, r.forecast) }} />
                </span>
              </li>
            ))}
          </ul>
          {(w.inside.length > 0 || w.unplanned.length > 0) && (
            <dl className="forecast-week__sides">
              {side('In your forecast', w.inside)}
              {side('Outside your forecast', w.unplanned)}
            </dl>
          )}
          {w.unplanned.length > 0 && w.unplanned.length <= 8 && (
            <div className="forecast-week__unplanned">
              <span className="label">Taken outside the forecast</span>
              <ul>
                {w.unplanned.map((t) => (
                  <li key={t.id}>
                    {t.currency_pair} · {t.setup} · <span className={t.result_r >= 0 ? 'num-gain' : 'num-loss'}>{fmtR(t.result_r)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
