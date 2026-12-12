import { useState } from 'react';
import { loadReflection, saveReflection, type Reflection } from '../../domain/review/reflection';
import { Icon } from '../../ui/primitives';

export interface WeekStep {
  label: string;
  done: boolean;
  /** Short progress, e.g. "3 of 7". */
  detail?: string;
}

/** The weekly review as five steps, one shown at a time; Create review page turns primary once the work is done. */
export function WeekChecklist({ steps, active, onPick, published, onPublish }: { steps: WeekStep[]; active: number; onPick: (i: number) => void; published: boolean; onPublish: () => void }) {
  const ready = steps.every((s) => s.done);
  return (
    <nav className="panel week-steps" aria-label="Weekly review steps" id="week-steps">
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
      <button className={`btn btn--sm ${ready && !published ? 'btn--primary' : 'btn--ghost'}`} onClick={onPublish}>
        <Icon name={published ? 'check' : 'send'} size={14} /> {published ? 'Review page created · again' : 'Create review page'}
      </button>
    </nav>
  );
}

/** The reflection questions, answered here and included when the review is published. */
export function ReflectionPanel({ planKey, questions, onChange }: { planKey: string; questions: string[]; onChange: (r: Reflection) => void }) {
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
      </div>
    </section>
  );
}
