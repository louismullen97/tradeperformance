import { useEffect, useRef, useState } from 'react';
import type { LocalStorageRows } from '../../domain/centre/playbook';
import { centreTarget } from '../../domain/centre/settings';
import { localIsoNow, momentDay, momentLabel, momentTime, MOMENT_OUTCOMES, MOMENT_TYPES, type Moment, type MomentType } from '../../domain/moments/moments';
import { plainError } from '../../domain/plainError';
import type { TradeFieldValue } from '../../domain/trades/types';
import type { TradeSync, UpdateTradeRequest } from '../../domain/trades/writeback';
import { sendTradeEdit } from '../../sources/http/reviewPublisher';
import { Icon, Spinner } from '../../ui/primitives';
import { TagPicker } from '../../ui/TagPicker';
import { forgetImages, TradeImages } from '../journal/TradeImages';

const EMOTIONS = ['Calm', 'Confident', 'Hesitant', 'Impatient', 'FOMO', 'Fearful', 'Revenge', 'News risk'];
const TYPE_HINT: Record<MomentType, string> = {
  Took: "I'm taking this",
  Avoided: 'Saw it, chose not to take it',
  Watching: 'Waiting for it to form',
  Thought: 'Something on my mind',
};
type Shot = NonNullable<UpdateTradeRequest['images']>[number] & { preview: string };

/** Screenshots go to Notion as base64; big ones are re-encoded as JPEG to stay under Notion's 5 MB limit. */
async function toShot(file: File): Promise<Shot> {
  let blob: Blob = file;
  let type = file.type || 'image/png';
  if (file.size > 3.5 * 1024 * 1024) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / bmp.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    blob = await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("Couldn't read that image."))), 'image/jpeg', 0.85));
    type = 'image/jpeg';
  }
  const dataUrl = await new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(new Error("Couldn't read that image."));
    r.readAsDataURL(blob);
  });
  const ext = type.split('/')[1].replace('jpeg', 'jpg');
  return { filename: `moment-${Date.now().toString(36)}.${ext}`, contentType: type, base64: dataUrl.split(',')[1], preview: dataUrl };
}

/**
 * Log or open a Moment. A centred pop-out over the page (a full-width sheet on a phone);
 * clicking the dimmed background or pressing Esc closes it, keeping an unsaved draft.
 */
export function MomentDialog({
  open,
  moment,
  onClose,
  onSaved,
  onTookIt,
  repo,
  sync,
  live,
  pairs,
  setups,
}: {
  open: boolean;
  /** Null for a new Moment. */
  moment: Moment | null;
  onClose: () => void;
  onSaved: (m: Moment) => void;
  /** "Took it" on a Watching Moment: log the trade with its pair and setup filled in. */
  onTookIt: (m: Moment) => void;
  repo: LocalStorageRows<Moment>;
  sync: TradeSync;
  live: boolean;
  /** Pairs and setups from the journal, offered as suggestions. */
  pairs: string[];
  setups: string[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [type, setType] = useState<MomentType>(moment?.type ?? 'Watching');
  const [pair, setPair] = useState(moment?.pair ?? '');
  const [setup, setSetup] = useState(moment?.setup ?? '');
  const [emotions, setEmotions] = useState<string[]>(moment?.emotions ?? []);
  const [thoughts, setThoughts] = useState(moment?.thoughts ?? '');
  const [acting, setActing] = useState(moment?.actingOnIt ?? '');
  const [profitable, setProfitable] = useState(moment?.profitableResponse ?? '');
  const [outcome, setOutcome] = useState<string | null>(moment?.outcome ?? null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const datasetId = centreTarget('moments');
  const sending = state.kind === 'sending';

  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
    if (!open && d?.open) d.close();
  }, [open]);

  const addFiles = async (files: Iterable<File>) => {
    try {
      const added = await Promise.all([...files].filter((f) => f.type.startsWith('image/')).map(toShot));
      setShots((s) => [...s, ...added].slice(0, 6));
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't add that screenshot.") });
    }
  };

  const save = async (overrides: Partial<Pick<Moment, 'type' | 'outcome'>> = {}): Promise<Moment | null> => {
    setState({ kind: 'sending' });
    const draft: Omit<Moment, 'id' | 'source'> = {
      loggedAt: moment?.loggedAt ?? localIsoNow(),
      type: overrides.type ?? type,
      title: moment?.title ?? null,
      pair: pair.trim() || null,
      setup: setup.trim() || null,
      emotions,
      thoughts: thoughts.trim() || null,
      actingOnIt: acting.trim() || null,
      profitableResponse: profitable.trim() || null,
      outcome: overrides.outcome !== undefined ? overrides.outcome : outcome,
      outcomeR: moment?.outcomeR ?? null,
    };
    try {
      let source: Moment['source'] = moment?.source ?? { kind: 'notion', datasetId: 'local', datasetName: 'Tradelens', recordId: `m${Date.now().toString(36)}` };
      if (live) {
        const target = moment?.source.datasetId ?? datasetId;
        if (!target || target === 'local') throw new Error('Add a Daily Log database to your Trading Centre in Notion, then sync, to save Moments.');
        const cols = await sync.columnsOf(target, 'moments');
        if (!cols.logged_at || !cols.moment_type) throw new Error('Your Daily Log needs a date column and a Type column. Sync it in Settings, then try again.');
        const byKey: Record<string, TradeFieldValue> = {
          logged_at: draft.loggedAt,
          moment_type: draft.type,
          title: draft.title ?? `${draft.type}${draft.pair ? ` · ${draft.pair}` : ''}${draft.setup ? ` · ${draft.setup}` : ''}`,
          currency_pair: draft.pair,
          setup: draft.setup,
          emotions: draft.emotions,
          thoughts: draft.thoughts,
          acting_on_it: draft.actingOnIt,
          profitable_response: draft.profitableResponse,
          outcome: draft.outcome,
        };
        const values = Object.fromEntries(Object.entries(byKey).filter(([k]) => cols[k]).map(([k, v]) => [cols[k], v]));
        const page = await sendTradeEdit('/api/notion', { dataSourceId: target, pageId: moment?.source.recordId, values, images: shots.map(({ preview: _p, ...img }) => img) });
        source = { kind: 'notion', datasetId: target, datasetName: moment?.source.datasetName ?? 'Daily Log', recordId: page.id, recordUrl: page.url };
      }
      const saved: Moment = { ...draft, id: moment?.id ?? `${source.kind}:${source.datasetId}:${source.recordId}`, source };
      // Same id shape as a sync, so the next sync updates this row instead of adding a second one.
      const others = (await repo.list()).filter((m) => m.source.datasetId === source.datasetId && m.id !== saved.id);
      await repo.replaceDataset(source.datasetId, [...others, saved]);
      if (shots.length) forgetImages(saved.id);
      setShots([]);
      setState({ kind: 'idle' });
      onSaved(saved);
      return saved;
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't save the Moment.") });
      return null;
    }
  };

  const tookIt = async () => {
    const saved = await save({ type: 'Took' });
    if (saved) onTookIt(saved);
  };
  const close = () => !sending && onClose();
  const settleable = moment && (moment.type === 'Avoided' || moment.type === 'Watching');
  const time = moment ? momentTime(moment) : null;

  return (
    <dialog
      ref={ref}
      className="dialog moment-dialog"
      onClose={onClose}
      onCancel={(e) => sending && e.preventDefault()}
      // The dialog has no padding, so a click whose target is the dialog itself landed on the dimmed background.
      onClick={(e) => e.target === ref.current && close()}
      onPaste={(e) => void addFiles(e.clipboardData.files)}
      aria-labelledby="moment-title"
    >
      <header className="dialog__head">
        <div>
          <h2 id="moment-title" className="section-title">
            {moment ? momentLabel(moment) : 'New Moment'}
          </h2>
          <p className="section-sub">
            {moment ? `${moment.type} · ${momentDay(moment)}${time ? ` at ${time}` : ''}` : 'Capture it now in a few seconds. The reflection questions can wait for your daily review.'}
          </p>
        </div>
        <button className="icon-btn" onClick={close} aria-label="Close" disabled={sending}>
          <Icon name="x" size={14} />
        </button>
      </header>

      <div className="dialog__body moment">
        <div className="moment__types" role="radiogroup" aria-label="What is it?">
          {MOMENT_TYPES.map((t) => (
            <button key={t} type="button" role="radio" aria-checked={type === t} className={`moment__type moment__type--${t.toLowerCase()} ${type === t ? 'is-active' : ''}`} onClick={() => setType(t)} disabled={sending}>
              <span className="moment__dot" aria-hidden="true" />
              <span className="strong">{t}</span>
              <span className="small muted">{TYPE_HINT[t]}</span>
            </button>
          ))}
        </div>

        {type !== 'Thought' && (
          <div className="quick-log__grid">
            <label className="field">
              <span className="label">Pair (optional)</span>
              <input className="quick-log__input" list="moment-pairs" value={pair} onChange={(e) => setPair(e.target.value)} disabled={sending} />
              <datalist id="moment-pairs">{pairs.map((p) => <option key={p} value={p} />)}</datalist>
            </label>
            <label className="field">
              <span className="label">Setup (optional)</span>
              <input className="quick-log__input" list="moment-setups" value={setup} onChange={(e) => setSetup(e.target.value)} disabled={sending} />
              <datalist id="moment-setups">{setups.map((s) => <option key={s} value={s} />)}</datalist>
            </label>
          </div>
        )}

        <div className="field">
          <span className="label">Screenshots</span>
          {moment && live && <TradeImages trade={{ id: moment.id, source: moment.source, optional: {}, currency_pair: moment.pair ?? '', setup: momentLabel(moment) }} live />}
          <div className="moment__shots">
            {shots.map((s, i) => (
              <span key={s.filename} className="moment__shot">
                <img src={s.preview} alt={`New screenshot ${i + 1}`} />
                <button type="button" className="icon-btn" aria-label={`Remove screenshot ${i + 1}`} onClick={() => setShots((all) => all.filter((x) => x !== s))}>
                  <Icon name="x" size={12} />
                </button>
              </span>
            ))}
            <label className="moment__add">
              <Icon name="image" size={16} />
              <span className="small">
                Paste (Ctrl/⌘ V)
                <br />
                or choose
              </span>
              <input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && void addFiles(e.target.files)} disabled={sending} />
            </label>
          </div>
          {!live && shots.length > 0 && <span className="small muted">Demo data: screenshots aren't kept.</span>}
        </div>

        <TagPicker label="Key emotion or thought pattern" tone="neutral" options={EMOTIONS} value={emotions} onChange={setEmotions} />

        <label className="field">
          <span className="label">Thoughts and feelings</span>
          <textarea className="quick-log__input" rows={3} value={thoughts} onChange={(e) => setThoughts(e.target.value)} disabled={sending} />
        </label>

        <details className="quick-log__more" open={!!(acting || profitable)}>
          <summary>
            Reflect <span className="muted">(now or later)</span>
          </summary>
          <label className="field">
            <span className="label">What would acting on it look like?</span>
            <textarea className="quick-log__input" rows={2} value={acting} onChange={(e) => setActing(e.target.value)} disabled={sending} />
          </label>
          <label className="field">
            <span className="label">How does the profitable version of you respond to this?</span>
            <textarea className="quick-log__input" rows={2} value={profitable} onChange={(e) => setProfitable(e.target.value)} disabled={sending} />
          </label>
        </details>

        {settleable && (
          <div className="field">
            <span className="label">How did it play out?</span>
            <div className="segmented" role="radiogroup" aria-label="How did it play out?">
              {MOMENT_OUTCOMES.map((o) => (
                <button key={o} type="button" role="radio" aria-checked={outcome === o} className={outcome === o ? 'is-active' : ''} onClick={() => setOutcome(outcome === o ? null : o)} disabled={sending}>
                  {o}
                </button>
              ))}
            </div>
          </div>
        )}

        {state.kind === 'error' && (
          <p className="notice notice--error" role="alert">
            <Icon name="alert" size={14} /> {state.message}
          </p>
        )}

        <div className="dialog__actions">
          {moment?.type === 'Watching' && (
            <>
              <button className="btn btn--ghost" onClick={() => void save({ type: 'Avoided' }).then((m) => m && onClose())} disabled={sending}>
                Let it go
              </button>
              <button className="btn btn--ghost" onClick={() => void tookIt()} disabled={sending}>
                Took it
              </button>
            </>
          )}
          <button className="btn btn--primary" onClick={() => void save().then((m) => m && onClose())} disabled={sending}>
            {sending ? (
              <>
                <Spinner /> Saving…
              </>
            ) : moment ? (
              'Save'
            ) : (
              'Save Moment'
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
}
