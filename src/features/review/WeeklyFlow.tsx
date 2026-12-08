import { useState } from 'react';
import { loadReflection, saveReflection, type Reflection } from '../../domain/review/reflection';
import { Icon } from '../../ui/primitives';

export interface WeekStep {
  /** Section id to scroll to. */
  target: string;
  label: string;
  done: boolean;
  /** Short progress, e.g. "3 of 7". */
  detail?: string;
}

const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

/** The weekly review as a sequence: each step scrolls to its section; Publish turns primary once the work is done. */
export function WeekChecklist({ steps, published, onPublish }: { steps: WeekStep[]; published: boolean; onPublish: () => void }) {
  const ready = steps.every((s) => s.done);
  return (
    <nav className="panel week-steps" aria-label="Weekly review steps">
      <ol className="week-steps__list">
        {steps.map((s, i) => (
          <li key={s.target}>
            <button className={`week-steps__step ${s.done ? 'is-done' : ''}`} onClick={() => scrollTo(s.target)}>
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
        <Icon name={published ? 'check' : 'send'} size={14} /> {published ? 'Published · publish again' : 'Publish weekly review'}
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
