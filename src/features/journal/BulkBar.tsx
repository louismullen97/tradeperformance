import { useState } from 'react';
import { plainError } from '../../domain/plainError';
import { loadLabProjects } from '../../domain/lab/projects';
import { REVIEW_STATUS } from '../../domain/review/tradeReview';
import type { DataSourceConnector } from '../../domain/source/types';
import type { StandardTrade } from '../../domain/trades/types';
import type { TradeSync } from '../../domain/trades/writeback';
import type { TradeEditing } from '../review/useTradeEditing';
import { accountsOf, copyToTest, removeCopies, testHolds } from './TradeEdit';
import { offerUndo } from '../../ui/UndoToast';

/** Acts on the ticked journal rows at once: add to a test, mark reviewed, set the account. */
export function BulkBar({ picked, all, sync, connector, editing, live, onDone, onClear }: {
  picked: StandardTrade[];
  /** Every trade, tests included: a test never gets a second copy. */
  all: StandardTrade[];
  sync: TradeSync;
  connector: DataSourceConnector;
  editing: TradeEditing;
  live: boolean;
  onDone: () => void;
  onClear: () => void;
}) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const projects = loadLabProjects().filter((p) => !p.archived);
  const accounts = [...new Set(all.flatMap((t) => accountsOf(t.optional.account ?? null)))].sort();
  const toTest = async (id: string) => {
    const p = projects.find((x) => x.datasetId === id);
    if (!p) return;
    const todo = picked.filter((t) => t.source.kind === 'notion' && t.source.datasetId !== id && !testHolds(all, id, t));
    setBusy(true);
    setNote(`Adding ${todo.length} to ${p.name}…`);
    const copies: StandardTrade[] = [];
    const done = () => copies.length;
    const undo = () =>
      offerUndo(`Added ${copies.length} to ${p.name}`, () =>
        void removeCopies(copies, sync)
          .then(() => setNote(`Took ${copies.length} back out of ${p.name}.`))
          .catch((e) => setNote(plainError(e, "Couldn't take them all back out.")))
          .finally(onDone),
      );
    try {
      // One at a time: Notion rate-limits bursts.
      for (const t of todo) copies.push(await copyToTest(t, p, sync, connector));
      setNote(`Added ${done()} to ${p.name}${picked.length > todo.length ? ` · ${picked.length - todo.length} already there or not from Notion` : ''}.`);
      onDone();
    } catch (e) {
      setNote(`Added ${done()} of ${todo.length}. ${plainError(e, "Couldn't add the rest.")}`);
    } finally {
      setBusy(false);
      if (copies.length) undo();
    }
  };
  const each = (changes: (t: StandardTrade) => Record<string, string | string[]>, what: string) => {
    const label = `${what} ${picked.length} trade${picked.length === 1 ? '' : 's'}`;
    editing.onEditAll(picked, changes, label);
    setNote(`${label}.`);
  };
  return (
    <div className="bulk-bar" role="region" aria-label="Selected trades">
      <span className="strong">{picked.length} selected</span>
      {live && projects.length > 0 && (
        <select className="input input--sm" aria-label="Add the selected trades to a test" value="" disabled={busy} onChange={(e) => void toTest(e.target.value)}>
          <option value="">+ Add to test</option>
          {projects.map((p) => (
            <option key={p.datasetId} value={p.datasetId}>
              {p.name}
            </option>
          ))}
        </select>
      )}
      <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => each(() => ({ review_status: REVIEW_STATUS.reviewed }), 'Marked reviewed:')}>
        Mark reviewed
      </button>
      {accounts.length > 0 && (
        <select className="input input--sm" aria-label="Set the account of the selected trades" value="" disabled={busy} onChange={(e) => e.target.value && each(() => ({ account: [e.target.value] }), `Set account ${e.target.value} on`)}>
          <option value="">Set account…</option>
          {accounts.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      )}
      <button type="button" className="btn btn--ghost btn--sm" onClick={onClear}>
        Clear
      </button>
      {note && <span className="small muted" role="status">{note}</span>}
    </div>
  );
}
