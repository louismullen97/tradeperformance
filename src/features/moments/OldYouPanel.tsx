import { useRef } from 'react';
import { DEFAULT_SKIP_R, oldYouEquity, type Moment } from '../../domain/moments/moments';
import { LineChart } from '../../ui/charts/LineChart';
import { ChartExport } from '../../ui/ChartExport';
import { fmtR } from '../../ui/primitives';

/**
 * You against "old you": the version of you that also took every setup you rightly skipped.
 * The gap between the lines is the R your discipline kept.
 */
export function OldYouPanel({ dayR, moments, start, end, label }: { dayR: Map<string, number>; moments: Moment[]; start: string; end: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { points, skips, kept } = oldYouEquity(dayR, moments, start, end);
  if (skips === 0) return null;
  return (
    <section className="panel" id="old-you">
      <header className="panel__head">
        <div>
          <h2 className="section-title">You vs old you</h2>
          <p className="section-sub">
            Old you took the {skips} setup{skips === 1 ? '' : 's'} you rightly skipped. You're <strong className="num-gain">{fmtR(kept)}</strong> ahead because you didn't.
          </p>
        </div>
        <ChartExport target={ref} title={`You vs old you · ${label}`} subtitle={`${fmtR(kept)} kept by ${skips} good skip${skips === 1 ? '' : 's'}`} />
      </header>
      <div className="panel__body" ref={ref}>
        <LineChart
          height={220}
          series={[
            { key: 'you', label: 'You', color: 'var(--chart-1)', points: points.map((p) => ({ date: p.date, value: p.you })) },
            { key: 'old', label: 'Old you', color: 'var(--chart-ref)', reference: true, points: points.map((p) => ({ date: p.date, value: p.oldYou })) },
          ]}
          format={(v) => fmtR(v)}
          ariaLabel={`Cumulative R for ${label}: you ${fmtR(points.at(-1)?.you ?? 0)}, old you ${fmtR(points.at(-1)?.oldYou ?? 0)}`}
        />
        <p className="small muted">Good skips without an R entered count as a {DEFAULT_SKIP_R}R loss.</p>
      </div>
    </section>
  );
}
