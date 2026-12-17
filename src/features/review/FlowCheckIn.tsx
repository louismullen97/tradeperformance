import { useEffect, useState } from 'react';
import { centreTarget } from '../../domain/centre/settings';
import type { FlowEntry, FlowRepository } from '../../domain/flow/flow';
import { plainError } from '../../domain/plainError';
import { sendTradeEdit } from '../../sources/http/reviewPublisher';
import { Icon, Spinner } from '../../ui/primitives';
import type { ReviewPublishing } from './ReviewPage';

const SLOTS = ['Morning', 'Midday', 'Afternoon'];
const slotNow = () => {
  const h = new Date().getHours();
  return h < 11 ? 'Morning' : h < 15 ? 'Midday' : 'Afternoon';
};

/** One tap logs a flow reading for now: to the Flow Log in Notion when live, locally on demo data. */
export function FlowCheckIn({ date, repo, publishing, onAdded }: { date: string; repo: FlowRepository; publishing: Pick<ReviewPublishing, 'live' | 'apiBase' | 'sync'>; onAdded: (e: FlowEntry) => void }) {
  const [slot, setSlot] = useState(slotNow);
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'saved'; score: number } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const datasetId = centreTarget('flow');
  // Today's check-ins, so the number already picked for this time of day shows outlined.
  const [logged, setLogged] = useState<FlowEntry[]>([]);
  useEffect(() => void repo.list().then((l) => setLogged(l.filter((e) => e.date === date))), [repo, date]);
  const picked = logged.filter((e) => e.timeOfDay === slot).at(-1)?.score;

  // Live without a Flow Log there's nowhere to keep it: a local-only entry would vanish on the next load.
  if (publishing.live && !datasetId) return <p className="panel__body muted small">Connect a Flow Log database in <a className="link" href="#/settings">Settings</a> to log check-ins here.</p>;

  const log = async (score: number) => {
    setState({ kind: 'sending' });
    try {
      let source: FlowEntry['source'] = { kind: 'notion', datasetId: 'local', datasetName: 'Tradelens', recordId: `c${Date.now().toString(36)}` };
      if (publishing.live && datasetId) {
        const cols = await publishing.sync.columnsOf(datasetId, 'flow');
        if (!cols.date || !cols.flow_score) throw new Error('Your Flow Log needs a Date and a Flow score column. Sync it in Settings, then try again.');
        const values: Record<string, string | number> = { [cols.date]: date, [cols.flow_score]: score };
        if (cols.time_of_day) values[cols.time_of_day] = slot;
        const page = await sendTradeEdit(publishing.apiBase, { dataSourceId: datasetId, values });
        source = { kind: 'notion', datasetId, datasetName: 'Flow Log', recordId: page.id, recordUrl: page.url };
      }
      // Same id shape as an import, so the next sync updates this entry instead of duplicating it.
      const entry: FlowEntry = { id: `notion:${source.datasetId}:${source.recordId}`, date, score, timeOfDay: slot, positive: [], negative: [], notes: null, source };
      await repo.upsertMany([entry]);
      setLogged((l) => [...l, entry]);
      onAdded(entry);
      setState({ kind: 'saved', score });
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't save the check-in.") });
    }
  };

  const sending = state.kind === 'sending';
  return (
    <div className="panel__body flow-checkin">
      <div className="segmented" role="radiogroup" aria-label="Time of day">
        {SLOTS.map((s) => (
          <button key={s} type="button" role="radio" aria-checked={slot === s} className={slot === s ? 'is-active' : ''} onClick={() => setSlot(s)} disabled={sending}>
            {s}
          </button>
        ))}
      </div>
      <div className="score-picker" role="group" aria-label="Log a flow check-in, 1 to 10">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            className={`score-picker__btn score-picker__btn--${n >= 8 ? 'high' : n >= 5 ? 'medium' : 'low'} ${picked === n ? 'is-logged' : ''}`}
            aria-label={picked === n ? `${n}, logged this ${slot.toLowerCase()}` : undefined}
            onClick={() => void log(n)}
            disabled={sending}
          >
            {n}
          </button>
        ))}
      </div>
      {sending && (
        <span className="small muted" role="status">
          <Spinner /> Saving…
        </span>
      )}
      {state.kind === 'saved' && (
        <span className="small num-gain" role="status">
          <Icon name="check" size={12} /> {slot} check-in logged: {state.score}/10
        </span>
      )}
      {state.kind === 'error' && (
        <span className="small num-loss" role="alert">
          {state.message}
        </span>
      )}
    </div>
  );
}
