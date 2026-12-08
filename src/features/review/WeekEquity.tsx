import { useState, type RefObject } from 'react';
import { dailyStats } from '../../domain/analytics/analytics';
import { DEFAULT_SKIP_R, oldYouEquity, oldYouLine, type Moment } from '../../domain/moments/moments';
import type { StandardTrade } from '../../domain/trades/types';
import { LineChart } from '../../ui/charts/LineChart';
import { ChartExport } from '../../ui/ChartExport';
import { fmtR } from '../../ui/primitives';

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The week's equity curve, with two optional comparison lines: "old you" (who also took every setup
 * you rightly skipped) and "missed" (if you'd also taken the trades you missed).
 */
export function WeekEquity({ taken, missed, moments, start, end, label, chartRef: ref }: { taken: StandardTrade[]; missed: StandardTrade[]; moments: Moment[]; start: string; end: string; label: string; chartRef: RefObject<HTMLDivElement | null> }) {
  const [show, setShow] = useState({ old: false, missed: false });
  const dayR = new Map([...dailyStats(taken).values()].map((d) => [d.date, d.netR]));
  const missedR = new Map<string, number>();
  for (const t of missed) missedR.set(t.trade_date, (missedR.get(t.trade_date) ?? 0) + t.result_r);
  // Missed days get a point too, so every line shares the same days.
  for (const d of missedR.keys()) if (!dayR.has(d)) dayR.set(d, 0);
  const { points, skips, kept } = oldYouEquity(dayR, moments, start, end);
  let withMissed = 0;
  const missedPoints = points.map((p) => ({ date: p.date, value: r2((withMissed += (dayR.get(p.date) ?? 0) + (missedR.get(p.date) ?? 0))) }));
  const you = points.at(-1)?.you ?? 0;
  const toggles = [
    { key: 'old' as const, label: 'Old you', color: 'var(--chart-ref)', available: skips > 0, empty: 'No good skips settled this week' },
    { key: 'missed' as const, label: 'Missed', color: 'var(--chart-3)', available: missed.length > 0, empty: 'No missed trades this week' },
  ];
  const subtitle = [`Cumulative R · ${fmtR(you)}`, show.old && skips ? oldYouLine(skips) : null].filter(Boolean).join(' · ');

  return (
    <section className="panel" id="week-equity">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Equity</h2>
          <p className="section-sub">Compare with</p>
        </div>
        <div className="week-equity__toggles" role="group" aria-label="Compare with">
          {toggles.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`week-equity__toggle ${show[t.key] ? 'is-active' : ''}`}
              aria-pressed={show[t.key]}
              disabled={!t.available}
              title={t.available ? undefined : t.empty}
              onClick={() => setShow((s) => ({ ...s, [t.key]: !s[t.key] }))}
            >
              <span className="moment__dot" style={{ background: t.color }} aria-hidden="true" />
              {t.label}
            </button>
          ))}
        </div>
        <ChartExport target={ref} title={`Equity · ${label}`} subtitle={subtitle} />
      </header>
      <div className="panel__body" ref={ref}>
        <LineChart
          height={220}
          series={[
            { key: 'you', label: 'You', color: 'var(--chart-1)', points: points.map((p) => ({ date: p.date, value: p.you })) },
            ...(show.old && skips ? [{ key: 'old', label: 'Old you', color: 'var(--chart-ref)', points: points.map((p) => ({ date: p.date, value: p.oldYou })) }] : []),
            ...(show.missed && missed.length ? [{ key: 'missed', label: 'With missed', color: 'var(--chart-3)', points: missedPoints }] : []),
          ]}
          format={(v) => fmtR(v)}
          ariaLabel={`Cumulative R for ${label}: ${fmtR(you)}`}
        />
        {show.old && skips > 0 && (
          <p className="small muted">
            {oldYouLine(skips)} The gap is what avoiding them saved you ({fmtR(kept)}). Old you takes each as a loss: the R you entered, or {DEFAULT_SKIP_R}R.
          </p>
        )}
        {show.missed && missed.length > 0 && (
          <p className="small muted">
            Taking the {missed.length} missed trade{missed.length === 1 ? '' : 's'} too would have made {fmtR(missedPoints.at(-1)?.value ?? you)} instead of {fmtR(you)}.
          </p>
        )}
      </div>
    </section>
  );
}
