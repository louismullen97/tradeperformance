import { useContext, useEffect, useState } from 'react';
import { decisionSummary, momentDay, momentLabel, momentTime, MOMENT_OUTCOMES, settleable, type Moment } from '../../domain/moments/moments';
import { plainError } from '../../domain/plainError';
import { fmtDate, Icon, Spinner } from '../../ui/primitives';
import { saveMoment, type MomentServices } from './saveMoment';
import { LessonsContext } from '../lab/saveLesson';

const OUTCOME_TONE: Record<string, string> = { 'Good skip': 'gain', Missed: 'loss', "Didn't trigger": 'neutral' };

/**
 * Weekly review step: settle each setup you skipped or watched with one tap.
 * Unsettled ones come first; an optional R appears only after Good skip or Missed.
 */
export function DecisionsPanel({ services, start, end, onOpen, onChange }: { services: MomentServices; start: string; end: string; onOpen: (m: Moment) => void; onChange: (list: Moment[]) => void }) {
  const [list, setList] = useState<Moment[] | null>(null);
  // Log trade, for turning a missed skip into a missed trade with its would-be P/L.
  const lab = useContext(LessonsContext);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSettled, setShowSettled] = useState(false);
  // Settled this visit: stay in place so the optional R can be added without the row jumping away.
  const [justSettled, setJustSettled] = useState<Set<string>>(new Set());

  useEffect(
    () =>
      void services.repo.list().then((all) =>
        setList(
          all
            .filter((m) => settleable(m) && momentDay(m) >= start && momentDay(m) <= end)
            .sort((a, b) => Date.parse(a.loggedAt) - Date.parse(b.loggedAt)),
        ),
      ),
    [services.repo, start, end],
  );
  const sum = decisionSummary(list ?? []);
  useEffect(() => void (list && onChange(list)), [list]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list || list.length === 0) return null;

  const update = async (m: Moment, patch: Partial<Pick<Moment, 'outcome' | 'outcomeR'>>) => {
    setBusy(m.id);
    setError(null);
    try {
      const { id: _id, source: _s, ...draft } = m;
      // A setup still being watched at the end of the week is settled as avoided.
      const saved = await saveMoment({ ...draft, ...patch, type: patch.outcome ? 'Avoided' : m.type }, m, services);
      setList((l) => l!.map((x) => (x.id === m.id ? saved : x)));
      setJustSettled((s) => new Set(s).add(m.id));
    } catch (e) {
      setError(plainError(e, "Couldn't save that decision."));
    } finally {
      setBusy(null);
    }
  };

  const open = list.filter((m) => !m.outcome || justSettled.has(m.id));
  const settled = list.filter((m) => m.outcome && !justSettled.has(m.id));
  const row = (m: Moment) => (
    <li key={m.id} className="decision">
      <button className="decision__what" onClick={() => onOpen(m)} title="Open the Moment and its screenshots">
        <span className="decision__when small muted">
          {fmtDate(momentDay(m))}
          {momentTime(m) ? ` · ${momentTime(m)}` : ''}
        </span>
        <span className="strong">{momentLabel(m)}</span>
        {m.emotions.length > 0 && <span className="small muted">{m.emotions.join(', ')}</span>}
      </button>
      <div className="decision__pick" role="radiogroup" aria-label={`How did ${momentLabel(m)} play out?`}>
        {MOMENT_OUTCOMES.map((o) => (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={m.outcome === o}
            className={`decision__btn decision__btn--${OUTCOME_TONE[o]} ${m.outcome === o ? 'is-active' : ''}`}
            onClick={() => void update(m, { outcome: m.outcome === o ? null : o, outcomeR: o === "Didn't trigger" ? null : m.outcomeR })}
            disabled={busy === m.id}
          >
            {o}
          </button>
        ))}
        {busy === m.id && <Spinner />}
      </div>
      {(m.outcome === 'Good skip' || m.outcome === 'Missed') && (
        <label className="decision__r small">
          <span className="muted">{m.outcome === 'Missed' ? 'Would have made' : 'Would have lost'}</span>
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            placeholder="R"
            aria-label="R, optional"
            defaultValue={m.outcomeR === null ? '' : Math.abs(m.outcomeR)}
            onBlur={(e) => {
              const r = e.target.value === '' ? null : Math.abs(Number(e.target.value));
              if (r !== (m.outcomeR === null ? null : Math.abs(m.outcomeR))) void update(m, { outcomeR: r });
            }}
          />
          <span className="muted">R (optional)</span>
        </label>
      )}
      {m.outcome === 'Missed' && lab?.log && (
        <button type="button" className="btn btn--sm btn--ghost decision__log" onClick={() => lab.log!({ trade_status: 'missed', currency_pair: m.pair, setup: m.setup, trade_date: momentDay(m) })}>
          Add to missed trades
        </button>
      )}
    </li>
  );

  return (
    <section className="panel" id="review-decisions">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Decisions this week</h2>
          <p className="section-sub">
            {sum.settled < sum.total
              ? `${sum.total - sum.settled} setup${sum.total - sum.settled === 1 ? '' : 's'} you skipped or watched to settle. How did each play out? Open one to see its screenshots.`
              : 'All settled.'}
          </p>
        </div>
        {sum.settled > 0 && (
          <p className="decision__sum small">
            <span className="num-gain">
              {sum.goodSkips} good skip{sum.goodSkips === 1 ? '' : 's'}
              {sum.rKept ? ` · ${sum.rKept}R kept` : ''}
            </span>
            <span className="num-loss">
              {sum.missed} missed{sum.rLeft ? ` · ${sum.rLeft}R left` : ''}
            </span>
            {sum.noTrigger > 0 && <span className="muted">{sum.noTrigger} didn't trigger</span>}
          </p>
        )}
      </header>
      {error && (
        <p className="notice notice--error" role="alert">
          <Icon name="alert" size={14} /> {error}
        </p>
      )}
      <ol className="decisions">{open.map(row)}</ol>
      {settled.length > 0 && (
        <div className="panel__body">
          <button className="btn btn--ghost btn--sm" onClick={() => setShowSettled((s) => !s)} aria-expanded={showSettled}>
            {showSettled ? 'Hide' : 'Show'} {settled.length} settled
          </button>
          {showSettled && <ol className="decisions">{settled.map(row)}</ol>}
        </div>
      )}
    </section>
  );
}
