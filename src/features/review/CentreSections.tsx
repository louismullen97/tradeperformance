import { useState } from 'react';
import type { Segment } from '../../domain/analytics/edge';
import { winsToMistakes, type DayRow, type Discipline, type OpportunityGaps, type Panel, type RepeatableTag, type TradeQuality } from '../../domain/review/centre';
import { MAX_OBJECTIVES, type FocusGoal, type Improved, type PlanItem, type PlanStatus } from '../../domain/review/daily';
import { LineChart } from '../../ui/charts/LineChart';
import { fmtPct, fmtR, fmtWinRate, Icon, signTone, Stat } from '../../ui/primitives';

const dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmtDay = (iso: string) => dayFmt.format(new Date(`${iso}T00:00:00Z`));
const score = (n: number | null) => (n === null ? '—' : n.toFixed(1));

function ScoreChip({ label, value }: { label: string; value: number | null }) {
  const band = value === null ? 'none' : value >= 8 ? 'high' : value >= 5 ? 'medium' : 'low';
  return (
    <span className={`score-chip score-chip--${band}`} title={`${label}: ${value === null ? 'not logged' : `${value} / 10`}`}>
      <span className="score-chip__label">{label}</span>
      <span className="score-chip__value">{value === null ? '—' : Number(value.toFixed(1))}</span>
    </span>
  );
}

/** Week view: one card per trading day. */
export function DaySummaries({ rows, today, onOpen }: { rows: DayRow[]; today: string; onOpen?: (date: string) => void }) {
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Daily summaries</h2>
          <p className="section-sub">Each day's result next to how you rated it. Click a day to open its daily review.</p>
        </div>
      </header>
      <div className="day-cards">
        {rows.map((d) => {
          const future = d.date > today;
          return (
            <a
              key={d.date}
              href={`#/review/day/${d.date}`}
              onClick={(e) => {
                if (!onOpen || e.metaKey || e.ctrlKey) return;
                e.preventDefault();
                onOpen(d.date);
              }}
              className={`day-card ${future ? 'is-future' : ''} ${d.stats.netR > 0 ? 'day-card--gain' : d.stats.netR < 0 ? 'day-card--loss' : ''}`}>
              <span className="day-card__date">{fmtDay(d.date)}</span>
              <span className={`day-card__r ${signTone(d.stats.netR)}`}>{d.trades.length ? fmtR(d.stats.netR) : future ? '' : 'No trades'}</span>
              <span className="day-card__scores">
                <ScoreChip label="Perf" value={d.performanceScore} />
                <ScoreChip label="Flow" value={d.flowScore} />
              </span>
              {d.review ? (
                <span className="day-card__tags">
                  {d.review.wins.slice(0, 2).map((t) => (
                    <span key={t} className="tag tag--gain">
                      {t}
                    </span>
                  ))}
                  {d.review.mistakes.slice(0, 2).map((t) => (
                    <span key={t} className="tag tag--loss">
                      {t}
                    </span>
                  ))}
                </span>
              ) : (
                !future && (
                  <span className="day-card__missing">
                    No daily review
                  </span>
                )
              )}
            </a>
          );
        })}
      </div>
    </section>
  );
}

/** Discipline metrics: logging, clean days, scores on green vs red days, good trades vs mistakes. */
export function DisciplinePanel({ d, q, habits }: { d: Discipline; q: TradeQuality; habits?: { done: number; due: number } }) {
  const leaning =
    d.performanceOnGreen !== null && d.performanceOnRed !== null
      ? d.performanceOnGreen - d.performanceOnRed >= 1
        ? 'Your best-rated days are your green days — execution is driving results.'
        : d.performanceOnGreen - d.performanceOnRed <= -1
          ? 'You rated red days higher than green ones — results are coming despite execution, not because of it.'
          : 'Your self-rating barely differs between green and red days.'
      : 'Rate your performance daily to see whether good execution leads to good days.';
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Discipline</h2>
          <p className="section-sub">{leaning}</p>
        </div>
      </header>
      <div className={`metrics metrics--inset ${habits && habits.due > 0 ? 'metrics--three' : ''}`}>
        {habits && habits.due > 0 && <Stat label="Habits ticked" value={`${habits.done}/${habits.due}`} foot={`${Math.round((habits.done / habits.due) * 100)}% of your Today habits`} />}
        <Stat label="Daily reviews written" value={`${d.logged}/${d.days}`} foot={d.days - d.logged > 0 ? `${d.days - d.logged} day${d.days - d.logged === 1 ? '' : 's'} missing` : 'Every day logged'} />
        <Stat label="Wins to mistakes" value={winsToMistakes(d.winsCount, d.mistakesCount)} foot={`${d.winsCount} positive · ${d.mistakesCount} negative tags`} />
        <Stat label="Avg performance" value={score(d.avgPerformance)} unit="/10" foot={`Green days ${score(d.performanceOnGreen)} · red ${score(d.performanceOnRed)}`} />
        <Stat label="Good trades" value={fmtR(q.good.netR)} tone={q.good.netR > 0 ? 'positive' : q.good.netR < 0 ? 'negative' : undefined} foot={`${q.good.count} trade${q.good.count === 1 ? '' : 's'} with only good behaviour`} />
        <Stat label="Trades with mistakes" value={fmtR(q.mistakes.netR)} tone={q.mistakes.netR < 0 ? 'negative' : q.mistakes.netR > 0 ? 'positive' : undefined} foot={`${q.mistakes.count} trade${q.mistakes.count === 1 ? '' : 's'} with a mistake tagged`} />
      </div>
    </section>
  );
}

/** Month → week panels, quarter → month panels. */
export function SubPanels({ title, panels }: { title: string; panels: Panel[] }) {
  const max = Math.max(1, ...panels.map((p) => Math.abs(p.perf.netR)));
  return (
    <section className="panel">
      <header className="panel__head">
        <h2 className="section-title">{title}</h2>
      </header>
      <div className="sub-panels" style={{ ['--cols' as string]: panels.length }}>
        {panels.map((p) => (
          <div key={p.range.start} className="sub-panel">
            <div className="sub-panel__head">
              <span className="strong">{p.label}</span>
              <span className="muted small">
                {fmtDay(p.range.start).replace(/^\w+ /, '')} – {fmtDay(p.range.end).replace(/^\w+ /, '')}
              </span>
            </div>
            <div className={`sub-panel__r ${signTone(p.perf.netR)}`}>{p.perf.count ? fmtR(p.perf.netR) : '—'}</div>
            <span className="sub-panel__bar" aria-hidden="true">
              <span className={p.perf.netR >= 0 ? 'is-gain' : 'is-loss'} style={{ width: `${(Math.abs(p.perf.netR) / max) * 100}%` }} />
            </span>
            <dl className="sub-panel__stats">
              <div>
                <dt>Trades</dt>
                <dd>{p.perf.count}</dd>
              </div>
              <div>
                <dt>Win rate</dt>
                <dd>{fmtWinRate(p.perf.winRate)}</dd>
              </div>
              <div>
                <dt>Performance</dt>
                <dd>{score(p.avgPerformance)}</dd>
              </div>
              <div>
                <dt>Flow</dt>
                <dd>{score(p.avgFlow)}</dd>
              </div>
            </dl>
            <div className="sub-panel__tags">
              {p.topWin && <span className="tag tag--gain">{p.topWin}</span>}
              {p.topMistake && <span className="tag tag--loss">{p.topMistake}</span>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The last six months side by side. The month being reviewed is highlighted; click a month to open it. */
export function MonthByMonth({ panels, current, onPick }: { panels: Panel[]; current: string; onPick: (start: string) => void }) {
  if (panels.length < 2) return null;
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Month by month</h2>
          <p className="section-sub">How this month compares with the ones before it.</p>
        </div>
      </header>
      <div className="table-wrap">
        <table className="table month-table">
          <thead>
            <tr>
              <th>Month</th>
              <th className="num">Trades</th>
              <th className="num">Win rate</th>
              <th className="num">Net R</th>
              <th className="num">P/L</th>
              <th className="num">Profit factor</th>
              <th className="num">Performance</th>
              <th className="num">Objectives kept</th>
              <th>Top mistake</th>
            </tr>
          </thead>
          <tbody>
            {panels.map((p) => (
              <tr key={p.range.start} className={p.range.start === current ? 'is-current' : undefined}>
                <td>
                  <button className="link month-table__pick" onClick={() => onPick(p.range.start)} aria-current={p.range.start === current ? 'true' : undefined}>
                    {p.range.label}
                  </button>
                </td>
                <td className="num">{p.perf.count}</td>
                <td className="num">{fmtWinRate(p.perf.winRate)}</td>
                <td className={`num ${signTone(p.perf.netR)}`}>{p.perf.count ? fmtR(p.perf.netR) : '—'}</td>
                <td className={`num ${signTone(p.perf.netPl)}`}>{p.perf.count ? fmtPct(p.perf.netPl) : '—'}</td>
                <td className="num">{p.perf.profitFactor === null ? '—' : p.perf.profitFactor.toFixed(2)}</td>
                <td className="num">{score(p.avgPerformance)}</td>
                <td className="num">{p.objectives?.total ? `${p.objectives.kept} of ${p.objectives.total}` : '—'}</td>
                <td>{p.topMistake ? <span className="tag tag--loss">{p.topMistake}</span> : <span className="muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Daily performance and flow scores over the period (same 0–10 scale). */
export function ScoreTrend({ rows }: { rows: DayRow[] }) {
  const has = rows.some((r) => r.performanceScore !== null || r.flowScore !== null);
  if (!has) return null;
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Performance trend</h2>
          <p className="section-sub">Daily performance and flow scores, out of 10.</p>
        </div>
      </header>
      <div className="panel__body">
        <LineChart
          height={200}
          startAtZero={false}
          baseline={null}
          series={[
            { key: 'perf', label: 'Performance score', color: 'var(--chart-1)', points: rows.map((r) => ({ date: r.date, value: r.performanceScore })) },
            { key: 'flow', label: 'Flow score', color: 'var(--chart-2)', points: rows.map((r) => ({ date: r.date, value: r.flowScore })) },
          ]}
          format={(v) => String(Number(v.toFixed(1)))}
          ariaLabel="Daily performance and flow scores"
        />
      </div>
    </section>
  );
}

export function RepeatableTagsPanel({ tags }: { tags: RepeatableTag[] }) {
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Repeatable tags</h2>
          <p className="section-sub">Tags that showed up 3+ times, and the R attached to them. Day tags use that day's net R.</p>
        </div>
      </header>
      {tags.length === 0 ? (
        <p className="panel__body muted">No tag appeared 3 or more times yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Tag</th>
                <th>Type</th>
                <th className="num">Count</th>
                <th className="num">Avg R</th>
                <th className="num">Net R</th>
              </tr>
            </thead>
            <tbody>
              {tags.slice(0, 12).map((t) => (
                <tr key={t.kind + t.tag}>
                  <td>
                    <span className={`tag tag--${t.tone === 'positive' ? 'gain' : t.tone === 'negative' ? 'loss' : 'neutral'}`}>{t.tag}</span>
                  </td>
                  <td className="muted">{t.kind}</td>
                  <td className="num">{t.count}</td>
                  <td className={`num ${signTone(t.avgR)}`}>{fmtR(t.avgR)}</td>
                  <td className={`num ${signTone(t.netR)}`}>{fmtR(t.netR)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export interface FocusCandidate {
  source: string;
  label: string;
  goal: FocusGoal;
}

export function GapsPanel({ g, onFocus, focused }: { g: OpportunityGaps; onFocus?: (c: FocusCandidate) => void; focused?: Set<string> }) {
  const items: { icon: 'alert' | 'info'; text: React.ReactNode; focus?: FocusCandidate }[] = [];
  if (g.missedWinners)
    items.push({ icon: 'info', text: <><strong className="num-gain">{fmtR(g.missedWinnersR)}</strong> left on the table from {g.missedWinners} missed winner{g.missedWinners === 1 ? '' : 's'}.</> });
  if (g.mistakeTrades)
    items.push({ icon: 'alert', text: <><strong className={signTone(g.mistakeTradesR)}>{fmtR(g.mistakeTradesR)}</strong> from {g.mistakeTrades} trade{g.mistakeTrades === 1 ? '' : 's'} tagged with a mistake.</> });
  if (g.costliestMistake)
    items.push({
      icon: 'alert',
      text: <>Costliest habit: <strong>{g.costliestMistake.tag}</strong> — {fmtR(g.costliestMistake.netR)} across {g.costliestMistake.count} {g.costliestMistake.kind.startsWith('Day') ? 'days' : 'trades'}.</>,
      focus: g.costliestMistake.groupKey ? { source: `${g.costliestMistake.groupKey}=${g.costliestMistake.tag}`, label: g.costliestMistake.tag, goal: 'fewer' } : undefined,
    });
  for (const l of g.leaks)
    items.push({
      icon: 'alert',
      text: <>Leak: <strong>{l.factors.map((f) => f.value).join(' + ')}</strong> — {fmtR(l.stats.avgR)} per trade over {l.stats.count} trades.</>,
      focus: { source: l.key, label: l.factors.map((f) => f.value).join(' + '), goal: 'better_r' },
    });
  if (g.unloggedDays) items.push({ icon: 'info', text: <>{g.unloggedDays} trading day{g.unloggedDays === 1 ? '' : 's'} without a daily review. Gaps in the data hide patterns.</> });
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Opportunity gaps</h2>
          <p className="section-sub">Where R is leaking or being left behind.</p>
        </div>
      </header>
      {items.length === 0 ? (
        <p className="panel__body muted">No gaps found. Clean month.</p>
      ) : (
        <ul className="gap-list">
          {items.map((it, i) => (
            <li key={i}>
              <Icon name={it.icon} size={14} />
              <span>{it.text}</span>
              {it.focus && onFocus &&
                (focused?.has(it.focus.source) ? (
                  <span className="status-pill status-pill--gain">Focus area</span>
                ) : (
                  <button className="btn btn--xs btn--ghost" onClick={() => onFocus(it.focus!)}>
                    Make this a focus area
                  </button>
                ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function PatternsPanel({ edge, needsWork }: { edge: Segment[]; needsWork: Segment[] }) {
  const list = (items: Segment[], kind: 'gain' | 'loss') =>
    items.length === 0 ? (
      <p className="muted small">Not enough evidence yet.</p>
    ) : (
      <ul className="pattern-list">
        {items.map((s) => (
          <li key={s.key}>
            <span className="strong">{s.factors.map((f) => f.value).join(' + ')}</span>
            <span className={`num num-${kind}`}>{fmtR(s.stats.avgR)}</span>
            <span className="muted small">
              {s.stats.count} trades · {fmtWinRate(s.stats.winRate)} win
            </span>
          </li>
        ))}
      </ul>
    );
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Patterns</h2>
          <p className="section-sub">What the quarter's trades say about your edge.</p>
        </div>
        <a className="link small" href="#/strategy">
          By setup <Icon name="arrowRight" size={12} />
        </a>
      </header>
      <div className="pattern-cols">
        <div>
          <h3 className="label">Where your edge is</h3>
          {list(edge, 'gain')}
        </div>
        <div>
          <h3 className="label">Needs work</h3>
          {list(needsWork, 'loss')}
        </div>
      </div>
    </section>
  );
}

const NEXT_STATUS: Record<PlanStatus, PlanStatus> = { open: 'kept', kept: 'missed', missed: 'open', carried: 'open' };
const STATUS_LABEL: Record<PlanStatus, string> = { open: 'Open', kept: 'Kept', missed: 'Missed', carried: 'Carried forward' };
const IMPROVED_LABEL: Record<Improved, string> = { yes: 'Yes', partly: 'Partly', no: 'No' };

/** Commitments (week), focus areas (month) or strategic objectives (quarter). */
export function PlanPanel({
  title,
  hint,
  items,
  onChange,
  nextTitle,
  nextItems,
  onNextChange,
  syncNote,
  onCarry,
  heading,
}: {
  syncNote?: React.ReactNode;
  /** Weekly objectives: assess each one and carry it into next week. Turns on the objective details. */
  onCarry?: (id: string) => void;
  /** The panel's heading, e.g. "Objectives"; `title` and `nextTitle` head the two columns. */
  heading: string;
  title: string;
  hint: string;
  items: PlanItem[];
  onChange: (items: PlanItem[]) => void;
  nextTitle: string;
  nextItems: PlanItem[];
  onNextChange: (items: PlanItem[]) => void;
}) {
  return (
    <section className="panel" id="review-objectives">
      <header className="panel__head">
        <div>
          <h2 className="section-title">{heading}</h2>
          <p className="section-sub">
            {hint}
            {syncNote && <> {syncNote}</>}
          </p>
        </div>
        {items.length > 0 && (
          <span className="muted small">
            {items.filter((i) => i.status === 'kept').length} of {items.length} kept
          </span>
        )}
      </header>
      <div className="plan-cols">
        <div>
          <h3 className="label">{title}</h3>
          <PlanList items={items} onChange={onChange} withStatus placeholder={`Add to ${title.toLowerCase()}…`} detail={onCarry && ((i, set) => <Assessment item={i} set={set} onCarry={() => onCarry(i.id)} />)} />
        </div>
        <div>
          <h3 className="label">{nextTitle}</h3>
          <PlanList
            items={nextItems}
            onChange={onNextChange}
            placeholder="Add one…"
            max={onCarry ? MAX_OBJECTIVES : undefined}
            detail={onCarry && ((i, set) => <ObjectiveFields item={i} set={set} />)}
          />
          {onCarry && <p className="muted small">Up to {MAX_OBJECTIVES}. Leave it empty if nothing needs work.</p>}
        </div>
      </div>
    </section>
  );
}

type Detail = (item: PlanItem, set: (patch: Partial<PlanItem>) => void) => React.ReactNode;

function PlanList({
  items,
  onChange,
  withStatus,
  placeholder,
  max,
  detail,
}: {
  items: PlanItem[];
  onChange: (items: PlanItem[]) => void;
  withStatus?: boolean;
  placeholder: string;
  max?: number;
  detail?: Detail;
}) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const text = draft.trim();
    if (!text) return;
    onChange([...items, { id: `p${Date.now().toString(36)}`, text, status: 'open' }]);
    setDraft('');
  };
  return (
    <div className="plan">
      {items.length > 0 && (
        <ul className="plan__list">
          {items.map((i) => (
            <li key={i.id} className={`plan__item plan__item--${i.status}`}>
              {withStatus && (
                <button
                  className={`plan__status plan__status--${i.status}`}
                  onClick={() => onChange(items.map((x) => (x.id === i.id ? { ...x, status: NEXT_STATUS[x.status] } : x)))}
                  title="Click to cycle: open → kept → missed"
                >
                  {i.status === 'kept' ? <Icon name="check" size={12} /> : i.status === 'missed' ? <Icon name="x" size={12} /> : null}
                  {STATUS_LABEL[i.status]}
                </button>
              )}
              <span className="plan__text">
                {i.text}
                {i.area && <span className="muted small"> · {i.area}</span>}
              </span>
              <button className="icon-btn" aria-label={`Remove ${i.text}`} onClick={() => onChange(items.filter((x) => x.id !== i.id))}>
                <Icon name="x" size={12} />
              </button>
              {detail && <div className="plan__detail">{detail(i, (patch) => onChange(items.map((x) => (x.id === i.id ? { ...x, ...patch } : x))))}</div>}
            </li>
          ))}
        </ul>
      )}
      {(max === undefined || items.length < max) && (
      <form
        className="plan__add"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
        <button className="btn btn--sm btn--ghost" type="submit" disabled={!draft.trim()}>
          Add
        </button>
      </form>
      )}
    </div>
  );
}

/** A text field that saves when you leave it, so Notion isn't written on every keystroke. */
function BlurField({ label, value, onSave, multiline }: { label: string; value: string | undefined; onSave: (v: string) => void; multiline?: boolean }) {
  const [draft, setDraft] = useState(value ?? '');
  const save = () => draft.trim() !== (value ?? '') && onSave(draft.trim());
  const props = { value: draft, onChange: (e: { target: { value: string } }) => setDraft(e.target.value), onBlur: save, 'aria-label': label, placeholder: label };
  return multiline ? <textarea rows={2} {...props} /> : <input {...props} />;
}

/** Next week's objective: what it means and the mistake or area it targets. */
function ObjectiveFields({ item, set }: { item: PlanItem; set: (patch: Partial<PlanItem>) => void }) {
  return (
    <details className="plan__more">
      <summary>{item.notes ? 'Details' : 'Add details'}</summary>
      <BlurField label="Description (optional)" value={item.notes} onSave={(notes) => set({ notes })} multiline />
      <BlurField label="Mistake or area it targets (optional)" value={item.area} onSave={(area) => set({ area })} />
    </details>
  );
}

/** This week's objective, set last week: was it achieved, on what evidence, and does it continue? */
function Assessment({ item, set, onCarry }: { item: PlanItem; set: (patch: Partial<PlanItem>) => void; onCarry: () => void }) {
  const done = item.status !== 'open';
  const [startOpen] = useState(!done && !item.evidence); // decided once, so saving a field doesn't fold it shut
  return (
    <details className="plan__more" open={startOpen}>
      <summary>{done ? `Assessed: ${STATUS_LABEL[item.status].toLowerCase()}` : 'Assess this objective'}</summary>
      {item.notes && <p className="muted small">{item.notes}</p>}
      <BlurField label="What evidence supports your assessment?" value={item.evidence} onSave={(evidence) => set({ evidence })} multiline />
      <div className="plan__question">
        <span className="small">Did the behaviour improve?</span>
        <span className="rate-picker" role="radiogroup" aria-label="Did the behaviour improve?">
          {(Object.keys(IMPROVED_LABEL) as Improved[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={item.improved === k} className={`rate-picker__btn ${item.improved === k ? 'is-active' : ''}`} onClick={() => set({ improved: k })}>
              {IMPROVED_LABEL[k]}
            </button>
          ))}
        </span>
      </div>
      <div className="plan__question">
        <span className="small">Achieved, or keep working on it?</span>
        <span className="plan__actions">
          <button type="button" className={`btn btn--sm ${item.status === 'kept' ? 'btn--primary' : 'btn--ghost'}`} onClick={() => set({ status: 'kept' })}>
            Completed
          </button>
          <button type="button" className={`btn btn--sm ${item.status === 'carried' ? 'btn--primary' : 'btn--ghost'}`} onClick={onCarry} disabled={item.status === 'carried'}>
            Carry forward
          </button>
          <button type="button" className={`btn btn--sm ${item.status === 'missed' ? 'btn--primary' : 'btn--ghost'}`} onClick={() => set({ status: 'missed' })}>
            Drop it
          </button>
        </span>
      </div>
    </details>
  );
}
