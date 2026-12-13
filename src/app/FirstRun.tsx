import type { SyncRow } from '../domain/centre/sync';
import { fmtR, Icon, ProgressBar, Spinner } from '../ui/primitives';

export interface FirstRunState {
  rows: SyncRow[];
  /** Set once the first sync has finished. */
  done?: { trades: number; netR: number; winRate: number | null };
}

const STATE: Record<SyncRow['state'], string> = { waiting: 'Waiting', syncing: 'Reading…', done: '', skipped: 'Linked', error: 'Needs a look in Settings' };

/** The first sync, shown as it happens: each database as it's read, then what's ready. */
export function FirstRun({ state, onClose }: { state: FirstRunState; onClose: () => void }) {
  const { rows, done } = state;
  // One step per database, plus finding them first and getting the Dashboard ready at the end.
  const read = rows.filter((r) => r.state !== 'waiting' && r.state !== 'syncing').length;
  const steps = rows.length + 2;
  const at = done ? steps : rows.length ? 1 + read : 0;
  return (
    <section className="panel first-run" aria-live="polite">
      <header className="panel__head">
        <div>
          <h2 className="section-title">{done ? 'Your journal is ready' : 'Reading your Notion'}</h2>
          <p className="section-sub">{done ? 'Everything below now comes from your Notion workspace.' : rows.length ? 'The first time takes about half a minute. You can keep using Tradelens meanwhile.' : 'Finding your databases…'}</p>
        </div>
        {done && (
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" size={14} />
          </button>
        )}
      </header>
      <div className="first-run__bar">
        <ProgressBar value={at} max={steps} label="First sync" />
        <span className="muted small">{done ? 'Done' : rows.length ? `${read} of ${rows.length} databases read` : 'Step 1: finding your databases'}</span>
      </div>
      {rows.length > 0 && (
        <ul className="first-run__list">
          {rows.map((r) => (
            <li key={r.id} className={`first-run__row is-${r.state}`}>
              <span>{r.name}</span>
              <span className="muted">
                {r.state === 'syncing' && <Spinner />} {r.state === 'done' ? `${r.count} ${r.count === 1 ? 'record' : 'records'}` : STATE[r.state]}
              </span>
            </li>
          ))}
        </ul>
      )}
      {done && done.trades > 0 && (
        <div className="first-run__done">
          <span>
            <strong>{done.trades} trades ready.</strong> {fmtR(done.netR)} net{done.winRate !== null ? `, ${Math.round(done.winRate * 100)}% win rate` : ''}.
          </span>
          <a className="btn btn--sm btn--primary" href="#/overview" onClick={onClose}>
            Open your Dashboard
          </a>
        </div>
      )}
    </section>
  );
}
