import { useEffect, useId, useRef, useState } from 'react';
import { markWeekReviewed, reviewedWeeks, weekStreak } from '../../domain/review/tradeReview';
import { buzz, celebrateOn } from '../../ui/motion';
import { loadReflection, saveReflection, type Reflection } from '../../domain/review/reflection';
import { loadMistakeLog, mistakeOptions, saveMistakes, type MistakeEntry } from '../../domain/review/mistakes';
import type { StandardTrade } from '../../domain/trades/types';
import { isMissed } from '../../domain/trades/status';
import { fmtDate, fmtR, Icon } from '../../ui/primitives';

export interface WeekStep {
  label: string;
  done: boolean;
  /** Short progress, e.g. "3 of 7". */
  detail?: string;
}

/** The weekly review as five steps, one shown at a time; Create review page turns primary once the work is done. */
export function WeekChecklist({ weekKey, steps, active, onPick, published, onPublish }: {
  /** The week's plan key (week:2026-11-23). */
  weekKey: string;
  steps: WeekStep[];
  active: number;
  onPick: (i: number) => void;
  published: boolean;
  onPublish: () => void;
}) {
  const ready = steps.every((s) => s.done);
  const finished = ready || published;
  const start = weekKey.slice(weekKey.indexOf(':') + 1);
  const [party, setParty] = useState<number | null>(null);
  const seen = useRef<{ key: string; finished: boolean } | null>(null);
  useEffect(() => {
    // Celebrate only when the week turns finished while you're on it, not when opening one already done.
    const was = seen.current?.key === weekKey ? seen.current.finished : null;
    seen.current = { key: weekKey, finished };
    if (!finished) return;
    if (!reviewedWeeks().has(weekKey)) markWeekReviewed(weekKey);
    if (was !== false || !celebrateOn()) return;
    setParty(weekStreak(reviewedWeeks(), start));
    buzz();
    const t = setTimeout(() => setParty(null), 2800);
    return () => clearTimeout(t);
  }, [weekKey, finished, start]);
  const streak = finished ? weekStreak(reviewedWeeks(), start) : 0;
  return (
    <StepBar id="week-steps" label="Weekly review steps" steps={steps} active={active} onPick={onPick}>
      {streak > 0 && (
        <span className="week-steps__streak">
          <Icon name="check" size={12} /> Week reviewed{streak > 1 ? ` · ${streak} in a row` : ''}
        </span>
      )}
      {party !== null && (
        <div className="week-done" role="status">
          <span className="week-done__burst" aria-hidden="true" />
          <span className="week-done__tick" aria-hidden="true">
            <Icon name="check" size={28} />
          </span>
          <strong>Week reviewed</strong>
          <span className="muted">{party > 1 ? `${party} weeks in a row` : 'First week of your streak'}</span>
        </div>
      )}
      <button className={`btn btn--sm ${ready && !published ? 'btn--primary' : 'btn--ghost'}`} onClick={onPublish}>
        <Icon name={published ? 'check' : 'send'} size={14} /> {published ? 'Review page created · again' : 'Create review page'}
      </button>
    </StepBar>
  );
}

/** The step bar shared by the daily and weekly reviews: one step on screen at a time, done steps ticked. */
export function StepBar({ id, label, steps, active, onPick, children }: { id?: string; label: string; steps: WeekStep[]; active: number; onPick: (i: number) => void; children?: React.ReactNode }) {
  return (
    <nav className="panel week-steps" aria-label={label} id={id}>
      <ol className="week-steps__list">
        {steps.map((s, i) => (
          <li key={s.label}>
            <button className={`week-steps__step ${s.done ? 'is-done' : ''} ${i === active ? 'is-active' : ''}`} aria-current={i === active ? 'step' : undefined} onClick={() => onPick(i)}>
              <span className="week-steps__mark" aria-hidden="true">
                {s.done ? <Icon name="check" size={12} /> : i + 1}
              </span>
              <span>
                {s.label}
                {s.detail && <span className="week-steps__detail">{s.detail}</span>}
              </span>
              <span className="sr-only">{s.done ? '(done)' : '(to do)'}</span>
            </button>
          </li>
        ))}
      </ol>
      {children}
    </nav>
  );
}

/** The reflection questions, answered here and included when the review is published. */
export function ReflectionPanel({ planKey, questions, onChange, trades = [], fromDaily = [] }: {
  planKey: string;
  questions: string[];
  onChange: (r: Reflection) => void;
  /** The week's taken and missed trades, to link a mistake to. */
  trades?: StandardTrade[];
  /** Mistakes tagged in the week's daily reviews, offered with one tap. */
  fromDaily?: string[];
}) {
  const [answers, setAnswers] = useState<Reflection>(() => loadReflection(planKey));
  const update = (q: string, v: string) => {
    const next = { ...answers, [q]: v };
    setAnswers(next);
    saveReflection(planKey, next);
    onChange(next);
  };
  return (
    <section className="panel" id="review-reflection">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Reflect on the week</h2>
          <p className="section-sub">Saved as you type, and included in the review page when you publish.</p>
        </div>
      </header>
      <div className="panel__body reflection">
        {questions.map((q) => (
          <label key={q} className="daily-field">
            <span className="label">{q}</span>
            <textarea className="textarea" rows={2} value={answers[q] ?? ''} onChange={(e) => update(q, e.target.value)} />
          </label>
        ))}
        <WeekMistakes planKey={planKey} trades={trades} fromDaily={fromDaily} />
      </div>
    </section>
  );
}

/** Each mistake this week, from a list you build as you go, optionally on the trade it happened in. */
function WeekMistakes({ planKey, trades, fromDaily }: { planKey: string; trades: StandardTrade[]; fromDaily: string[] }) {
  const [list, setList] = useState<MistakeEntry[]>(() => loadMistakeLog()[planKey] ?? []);
  const [options] = useState(() => mistakeOptions(loadMistakeLog()));
  const listId = useId();
  const set = (next: MistakeEntry[]) => {
    setList(next);
    saveMistakes(planKey, next.filter((m) => m.tag.trim()));
  };
  const edit = (i: number, patch: Partial<MistakeEntry>) => set(list.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const suggested = [...new Set(fromDaily)].filter((tag) => !list.some((m) => m.tag === tag));
  return (
    <div className="week-mistakes">
      <span className="label">Mistakes this week</span>
      <p className="muted small">One row each time it happened. Link the trade to see what it cost in your monthly review.</p>
      <datalist id={listId}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
      {list.map((m, i) => (
        <div key={i} className="week-mistakes__row">
          <input className="input" list={listId} aria-label={`Mistake ${i + 1}`} placeholder="e.g. Moved my stop" value={m.tag} onChange={(e) => edit(i, { tag: e.target.value })} />
          <select className="select" aria-label={`Trade for mistake ${i + 1}`} value={m.tradeId ?? ''} onChange={(e) => edit(i, { tradeId: e.target.value || undefined })}>
            <option value="">No trade</option>
            {trades.map((t) => (
              <option key={t.id} value={t.id}>
                {fmtDate(t.trade_date)} · {t.currency_pair} · {isMissed(t) ? `missed ${fmtR(t.result_r)}` : fmtR(t.result_r)}
              </option>
            ))}
          </select>
          <button type="button" className="icon-btn" aria-label={`Remove ${m.tag || `mistake ${i + 1}`}`} onClick={() => set(list.filter((_, j) => j !== i))}>
            <Icon name="x" size={14} />
          </button>
        </div>
      ))}
      <div className="week-mistakes__add">
        <button type="button" className="btn btn--sm btn--pill" onClick={() => setList([...list, { tag: '' }])}>
          + Mistake
        </button>
        {suggested.map((tag) => (
          <button key={tag} type="button" className="tag-toggle tag-toggle--neutral" title="Tagged in a daily review this week" onClick={() => set([...list, { tag }])}>
            + {tag}
          </button>
        ))}
      </div>
    </div>
  );
}
