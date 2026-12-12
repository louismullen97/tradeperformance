import { useEffect, useState } from 'react';
import { LocalStorageTradeRepository } from '../../domain/trades/repository';
import { dbStatus, pushTrades, readsFromDb, setReadsFromDb, type DbStatus } from '../../sources/http/db';
import { Spinner } from '../../ui/primitives';

/** Phase 1: Tradelens' own database, filled from Notion after every sync. */
export function DatabaseCard() {
  const [status, setStatus] = useState<DbStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const reading = readsFromDb();
  const refresh = () => void dbStatus().then(setStatus);
  useEffect(refresh, []);

  const copy = async () => {
    setBusy(true);
    setNote(null);
    try {
      // Always the Notion copy, whichever one the app is reading from.
      const n = await pushTrades(await new LocalStorageTradeRepository().list());
      setNote(n === null ? 'The database is not set up on this site yet.' : n ? `${n} trade${n === 1 ? '' : 's'} copied.` : 'Already up to date.');
      refresh();
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'Copying failed.');
    } finally {
      setBusy(false);
    }
  };
  const pick = (on: boolean) => {
    if (on === reading) return;
    setReadsFromDb(on);
    location.reload();
  };

  return (
    <section className="panel db-card">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Tradelens database (trial)</h2>
          <p className="small muted">Your trades are copied here from Notion after every sync. Notion stays the source of truth for now, and edits still go to Notion.</p>
        </div>
        {status?.ok && (
          <div className="segmented" role="radiogroup" aria-label="Read trades from">
            {[false, true].map((on) => (
              <button key={String(on)} role="radio" aria-checked={reading === on} className={reading === on ? 'is-active' : ''} onClick={() => pick(on)}>
                {on ? 'Database' : 'Notion'}
              </button>
            ))}
          </div>
        )}
      </header>
      <div className="db-card__body">
        {!status ? (
          <Spinner />
        ) : status.ok ? (
          <p className="small">
            <span className="strong">{status.trades} trades</span> in the database · reading trades from <span className="strong">{reading ? 'the database' : 'Notion'}</span>
          </p>
        ) : (
          <p className="small muted">{status.message}</p>
        )}
        {status?.ok && (
          <div className="db-card__actions">
            <button type="button" className="btn btn--sm" onClick={() => void copy()} disabled={busy}>
              {busy ? <Spinner /> : 'Copy from Notion now'}
            </button>
            <a className="btn btn--sm" href="/api/db/export" download>
              Export my data
            </a>
          </div>
        )}
        {note && (
          <p className="small muted" role="status">
            {note}
          </p>
        )}
      </div>
    </section>
  );
}
