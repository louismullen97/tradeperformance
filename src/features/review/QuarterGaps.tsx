import { useEffect, useState } from 'react';
import { fromStored, quarterGaps, weekNumber, type Parked, type Weekend } from '../../domain/weekend/weekend';
import type { PageStore } from '../../sources/http/pages';
import { Icon } from '../../ui/primitives';

const PARKED_ID = 'parked:list';
const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Ideas parked for the quarterly review (Mark: change the plan once a quarter, not every week). Synced like pages. */
export function useParked(store: PageStore) {
  const [, bump] = useState(0);
  useEffect(() => store.subscribe(() => bump((n) => n + 1)), [store]);
  const items = (store.get(PARKED_ID)?.props.items as Parked[] | undefined) ?? [];
  const save = (next: Parked[]) => store.save({ id: PARKED_ID, kind: 'body', title: '', type: 'parked', day: new Date().toISOString().slice(0, 10), doc: [], text: '', props: { items: next } });
  // Read fresh at call time, so two quick parks don't overwrite each other.
  const now = () => (store.get(PARKED_ID)?.props.items as Parked[] | undefined) ?? [];
  return {
    items,
    park: (text: string, from: string, kind?: Parked['kind']) => save([...now(), { id: crypto.randomUUID(), text, from, day: new Date().toISOString().slice(0, 10), status: 'parked', ...(kind && { kind }) }]),
    decide: (id: string, status: Parked['status']) => save(now().map((p) => (p.id === id ? { ...p, status } : p))),
  };
}

/** "I should change X": noted now, decided at the quarterly review. */
export function ParkIdea({ store, from, prompt = 'Something to change in your plan? Park it for the quarterly review.' }: { store: PageStore; from: string; prompt?: string }) {
  const { items, park } = useParked(store);
  const [text, setText] = useState('');
  const [done, setDone] = useState(false);
  const waiting = items.filter((p) => p.status === 'parked').length;
  return (
    <form
      className="park-idea"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        park(text.trim().slice(0, 300), from);
        setText('');
        setDone(true);
      }}
    >
      <label className="small muted" htmlFor={`park-${from}`}>
        {prompt}
      </label>
      <div className="park-idea__row">
        <input id={`park-${from}`} className="input" value={text} placeholder="e.g. Wait for the H4 close on 3rd-leg entries" onChange={(e) => (setText(e.target.value), setDone(false))} />
        <button className="btn" type="submit" disabled={!text.trim()}>
          Park it
        </button>
      </div>
      <span className="small muted" role="status">
        {done ? 'Parked ✓ · ' : ''}
        {waiting ? `${waiting} idea${waiting === 1 ? '' : 's'} waiting for the quarterly review` : ''}
      </span>
    </form>
  );
}

/** Quarterly review: what the Sunday comparisons with Mark add up to, and the parked ideas to accept or drop. */
export function QuarterGapsPanel({ store, start, end }: { store: PageStore; start: string; end: string }) {
  const { items, decide } = useParked(store);
  const weeks: Weekend[] = store
    .all()
    .filter((r) => r.type === 'weekend' && r.id.startsWith('weekend:'))
    .map((r) => fromStored(r.props.weekend, r.day));
  const q = quarterGaps(weeks, start, end);
  const parked = items.filter((p) => p.status === 'parked' || (p.day >= start && p.day <= end));
  if (!q.weeks && !parked.length) return null;
  const top = q.parts[0];
  const aligned = q.alignment.reduce((s, a) => s + a.aligned, 0);
  const total = q.alignment.reduce((s, a) => s + a.total, 0);
  return (
    <section className="panel quarter-gaps">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Gaps with Mark</h2>
          <p className="section-sub">
            {q.weeks} weekend{q.weeks === 1 ? '' : 's'} this quarter{total ? ` · aligned on ${aligned} of ${total} of Mark's pairs (${Math.round((aligned / total) * 100)}%)` : ''}
            {top ? ` · the gap was most often ${top.part.toLowerCase()}` : ''}
          </p>
        </div>
      </header>
      <div className="quarter-gaps__body">
        {q.parts.length > 0 && (
          <div>
            <h3 className="label">Where the gap was</h3>
            <ul className="quarter-gaps__bars">
              {q.parts.map((p) => (
                <li key={p.part}>
                  <span>{p.part}</span>
                  <span className="quarter-gaps__bar">
                    <i style={{ width: `${(p.n / q.parts[0].n) * 100}%` }} />
                  </span>
                  <span className="num">{p.n}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {q.alignment.length > 1 && (
          <div>
            <h3 className="label">Aligned with Mark, week by week</h3>
            <ol className="quarter-gaps__weeks">
              {q.alignment.map((a) => (
                <li key={a.weekOf} title={`Week ${weekNumber(a.weekOf)}: ${a.aligned} of ${a.total}`}>
                  <span className="quarter-gaps__col">
                    <i style={{ height: `${(a.aligned / a.total) * 100}%` }} />
                  </span>
                  <span className="small muted">W{weekNumber(a.weekOf)}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
        {q.notes.length > 0 && (
          <details>
            <summary className="small">What was missing ({q.notes.length})</summary>
            <ul className="quarter-gaps__notes">
              {q.notes.map((n, i) => (
                <li key={i} className="small">
                  <span className="strong">W{weekNumber(n.weekOf)} · {n.pair}</span> {n.parts.join(', ')}
                  {n.note && ` · ${n.note}`}
                </li>
              ))}
            </ul>
          </details>
        )}
        {parked.length > 0 && (
          <div>
            <h3 className="label">Parked ideas: decide them now</h3>
            <ul className="quarter-gaps__parked">
              {parked.map((p) => (
                <li key={p.id}>
                  <span>
                    {p.text}
                    <span className="small muted"> · {p.from}, {fmtDay(p.day)}</span>
                  </span>
                  {p.kind && <span className="tag">{p.kind === 'management' ? 'Management rule' : 'Entry rule'}</span>}
                  {p.status === 'parked' ? (
                    <span className="quarter-gaps__acts">
                      <button className="btn btn--sm btn--primary" onClick={() => decide(p.id, 'accepted')}>
                        Accept
                      </button>
                      <button className="btn btn--sm btn--ghost" onClick={() => decide(p.id, 'dropped')}>
                        Drop
                      </button>
                    </span>
                  ) : (
                    <span className="small">
                      {p.status === 'accepted' ? (
                        <a className="link small" href="#/plan">
                          <Icon name="check" size={11} /> {p.kind === 'management' ? 'Accepted · in your Management rules' : 'Accepted · update the plan'}
                        </a>
                      ) : (
                        'Dropped'
                      )}{' '}
                      <button className="link small" onClick={() => decide(p.id, 'parked')}>
                        Undo
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

/** Trading plan: management rules accepted at a quarterly review (read during the trade, kept apart from entry rules). */
export function ManagementRules({ store }: { store: PageStore }) {
  const { items, decide } = useParked(store);
  const rules = items.filter((p) => p.kind === 'management' && p.status === 'accepted');
  if (!rules.length) return null;
  return (
    <section className="panel management-rules">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Management rules</h2>
          <p className="section-sub">What to do once you're in, accepted at a quarterly review from the evidence.</p>
        </div>
      </header>
      <ul className="quarter-gaps__parked management-rules__list">
        {rules.map((p) => (
          <li key={p.id}>
            <span>
              {p.text}
              <span className="small muted"> · {p.from}</span>
            </span>
            <button className="btn btn--sm btn--ghost" title="Back to the parked list for the next quarterly review" onClick={() => decide(p.id, 'parked')}>
              Retire
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
