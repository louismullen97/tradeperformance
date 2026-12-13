import type { MistakePattern } from '../../domain/review/mistakes';
import { fmtR, signTone } from '../../ui/primitives';

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function trend(r: MistakePattern) {
  const d = r.total - r.prevTotal;
  if (!r.prevTotal) return <span className="muted">New</span>;
  if (!d) return <span className="muted">Same</span>;
  return <span className={d > 0 ? 'num-loss' : 'num-gain'}>{d > 0 ? `+${d}` : d}</span>;
}

/** Mistakes tagged in weekly reviews, by week: darker as it repeats, with the change from last period and its R cost. */
export function MistakePatterns({ weeks, rows, noun, onHabit, onPlan, done }: {
  weeks: string[];
  rows: MistakePattern[];
  noun: string;
  onHabit: (tag: string) => void;
  onPlan: (tag: string) => void;
  /** Tags already made a habit or put in the plan. */
  done: Set<string>;
}) {
  const max = Math.max(1, ...rows.flatMap((r) => r.perWeek));
  return (
    <section className="panel" id="review-mistakes">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Mistake patterns</h2>
          <p className="section-sub">From the mistakes you tagged in each weekly review. R cost counts the trades you linked them to.</p>
        </div>
      </header>
      {rows.length === 0 ? (
        <p className="panel__body muted">No mistakes tagged this {noun}. Tag them in the weekly review's Reflect step and they show here by week.</p>
      ) : (
        <div className="table-wrap">
          <table className="table mistake-grid">
            <thead>
              <tr>
                <th scope="col">Mistake</th>
                {weeks.map((w) => (
                  <th key={w} scope="col" className="mistake-grid__week" title={`Week of ${dayMonth.format(new Date(`${w}T00:00:00Z`))}`}>
                    {dayMonth.format(new Date(`${w}T00:00:00Z`))}
                  </th>
                ))}
                <th scope="col" className="num">Total</th>
                <th scope="col" className="num">vs last {noun}</th>
                <th scope="col" className="num">R cost</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.tag}>
                  <th scope="row">{r.tag}</th>
                  {r.perWeek.map((n, i) => (
                    <td key={weeks[i]} className="mistake-grid__cell" aria-label={`${n} in the week of ${weeks[i]}`}>
                      <span style={{ opacity: n ? 0.25 + (0.75 * n) / max : 1 }} className={n ? 'is-on' : ''}>
                        {n || ''}
                      </span>
                    </td>
                  ))}
                  <td className="num">{r.total}</td>
                  <td className="num">{trend(r)}</td>
                  <td className={`num ${signTone(r.costR)}`}>{r.costR ? fmtR(r.costR) : '—'}</td>
                  <td className="mistake-grid__act">
                    {done.has(r.tag) ? (
                      <span className="muted small">Added</span>
                    ) : r.repeating ? (
                      <>
                        <button type="button" className="btn btn--sm btn--ghost" onClick={() => onHabit(r.tag)}>
                          Make it a habit
                        </button>
                        <button type="button" className="btn btn--sm btn--ghost" onClick={() => onPlan(r.tag)}>
                          Add to plan
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
