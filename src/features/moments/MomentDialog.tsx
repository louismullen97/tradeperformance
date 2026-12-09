import { useEffect, useRef, useState } from 'react';
import {
  appendUpdate,
  localIsoNow,
  momentDay,
  momentLabel,
  momentTime,
  momentTrade,
  MOMENT_OUTCOMES,
  MOMENT_TYPES,
  parseUpdates,
  settleable,
  type Moment,
  type MomentType,
} from '../../domain/moments/moments';
import { plainError } from '../../domain/plainError';
import type { UpdateTradeRequest } from '../../domain/trades/writeback';
import { fmtDate, fmtR, Icon, signTone, Spinner } from '../../ui/primitives';
import { journalLink } from '../../domain/journal/journalQuery';
import type { StandardTrade } from '../../domain/trades/types';
import { TagPicker } from '../../ui/TagPicker';
import { TradeImages } from '../journal/TradeImages';
import { saveMoment, type MomentServices } from './saveMoment';

export const EMOTIONS = ['Calm', 'Confident', 'Hesitant', 'Impatient', 'FOMO', 'Fearful', 'Revenge', 'News risk'];
const TYPE_HINT: Record<MomentType, string> = {
  Took: "I'm taking this",
  Avoided: 'Saw it, chose not to take it',
  Watching: 'Waiting for it to form',
  Thought: 'Something on my mind',
};
export type Shot = NonNullable<UpdateTradeRequest['images']>[number] & { preview: string };
const nowTime = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Screenshots go to Notion as base64; big ones are re-encoded as JPEG to stay under Notion's 5 MB limit. */
export async function toShot(file: File, prefix = 'moment'): Promise<Shot> {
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
  return { filename: `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}.${ext}`, contentType: type, base64: dataUrl.split(',')[1], preview: dataUrl };
}

/**
 * Log a Moment, or open one to add to it as it develops. A centred pop-out over the page
 * (a bottom sheet on a phone); clicking the dimmed background or Esc closes it, keeping any draft.
 */
export function MomentDialog({
  open,
  moment,
  onClose,
  onSaved,
  onTookIt,
  services,
  trades,
  pairs,
  setups,
  planned = [],
  day,
}: {
  open: boolean;
  /** Null for a new Moment. */
  moment: Moment | null;
  onClose: () => void;
  onSaved: (m: Moment) => void;
  /** "Took it" on a Watching Moment: log the trade with its pair and setup filled in. */
  onTookIt: (m: Moment) => void;
  services: MomentServices;
  /** Your trades, for linking a Moment to the trade it became. */
  trades: StandardTrade[];
  /** Pairs and setups from the journal, offered as suggestions. */
  pairs: string[];
  setups: string[];
  /** The day's forecast as pair + setup: one click fills both. */
  planned?: { pair: string; setup: string | null }[];
  /** New Moment on a past day (YYYY-MM-DD); today when absent. */
  day?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [type, setType] = useState<MomentType>(moment?.type ?? 'Watching');
  const [pair, setPair] = useState(moment?.pair ?? '');
  const [setup, setSetup] = useState(moment?.setup ?? '');
  // New Moment: its emotions. Existing one: how you feel now (starts from the last update's feelings).
  const lastFeelings = moment ? (parseUpdates(moment.updates).filter((u) => u.emotions.length).at(-1)?.emotions ?? moment.emotions) : [];
  const [emotions, setEmotions] = useState<string[]>(lastFeelings);
  const [thoughts, setThoughts] = useState(moment?.thoughts ?? '');
  const [note, setNote] = useState('');
  const [acting, setActing] = useState(moment?.actingOnIt ?? '');
  const [profitable, setProfitable] = useState(moment?.profitableResponse ?? '');
  const [outcome, setOutcome] = useState<string | null>(moment?.outcome ?? null);
  const [tradeId, setTradeId] = useState<string | null>(moment?.tradeId ?? null);
  const linked = momentTrade({ tradeId }, trades);
  // Candidates: trades that day, the Moment's pair first.
  const sameDay = moment ? trades.filter((t) => t.trade_date === momentDay(moment)).sort((a, b) => Number(b.currency_pair === moment.pair) - Number(a.currency_pair === moment.pair)) : [];
  const [shots, setShots] = useState<Shot[]>([]);
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const sending = state.kind === 'sending';
  const updates = parseUpdates(moment?.updates ?? null);
  // The Emotions column holds every feeling logged; the start is what no later update brought in.
  const startFeelings = (moment?.emotions ?? []).filter((e) => !updates.some((u) => u.emotions.includes(e)));

  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
    if (!open && d?.open) d.close();
  }, [open]);

  const addFiles = async (files: Iterable<File>) => {
    try {
      const added = await Promise.all([...files].filter((f) => f.type.startsWith('image/')).map((f) => toShot(f)));
      setShots((s) => [...s, ...added].slice(0, 6));
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't add that screenshot.") });
    }
  };

  /** `event` is a line for the thread, e.g. "Took it", when the Moment's type changes. */
  const save = async (overrides: { type?: MomentType; event?: string } = {}): Promise<Moment | null> => {
    setState({ kind: 'sending' });
    const nextType = overrides.type ?? type;
    let log = moment?.updates ?? null;
    if (moment) {
      const feelingsChanged = !same(emotions, lastFeelings);
      const parts = [overrides.event ?? (nextType !== moment.type ? `Now ${nextType}` : ''), note.trim(), shots.length ? `Added ${shots.length === 1 ? 'a screenshot' : `${shots.length} screenshots`}` : '']
        .filter(Boolean)
        .join('. ');
      if (parts || feelingsChanged) log = appendUpdate(log, { time: nowTime(), emotions: feelingsChanged ? emotions : [], text: parts || 'Feeling changed' });
    }
    try {
      const saved = await saveMoment(
        {
          loggedAt: moment?.loggedAt ?? (day ? day + localIsoNow().slice(10) : localIsoNow()),
          type: nextType,
          title: moment?.title ?? null,
          pair: pair.trim() || null,
          setup: setup.trim() || null,
          // Every feeling logged along the way, so insights see the whole Moment.
          emotions: moment ? [...new Set([...moment.emotions, ...emotions])] : emotions,
          thoughts: thoughts.trim() || null,
          actingOnIt: acting.trim() || null,
          profitableResponse: profitable.trim() || null,
          outcome,
          outcomeR: moment?.outcomeR ?? null,
          updates: log,
          tradeId,
        },
        moment,
        services,
        shots.map(({ preview: _p, ...img }) => img),
      );
      setShots([]);
      setNote('');
      setState({ kind: 'idle' });
      onSaved(saved);
      return saved;
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't save the Moment.") });
      return null;
    }
  };

  const close = () => !sending && onClose();
  const saveAndClose = (o?: Parameters<typeof save>[0]) => void save(o).then((m) => m && onClose());
  const time = moment ? momentTime(moment) : null;

  const shotPicker = (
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
  );

  const typePicker = (
    <div className="moment__types" role="radiogroup" aria-label="What is it?">
      {MOMENT_TYPES.map((t) => (
        <button key={t} type="button" role="radio" aria-checked={type === t} className={`moment__type moment__type--${t.toLowerCase()} ${type === t ? 'is-active' : ''}`} onClick={() => setType(t)} disabled={sending}>
          <span className="moment__dot" aria-hidden="true" />
          <span className="strong">{t}</span>
          <span className="small muted">{TYPE_HINT[t]}</span>
        </button>
      ))}
    </div>
  );

  const pairSetup = type !== 'Thought' && (
    <>
    {planned.length > 0 && (
      <div className="field">
        <span className="label">From your forecast</span>
        <div className="tag-picker">
          {planned.map((f) => {
            const on = pair === f.pair && setup === (f.setup ?? '');
            return (
              <button key={`${f.pair}|${f.setup}`} type="button" className={`tag-toggle tag-toggle--neutral ${on ? 'is-active' : ''}`} aria-pressed={on} onClick={() => (setPair(f.pair), setSetup(f.setup ?? ''))} disabled={sending}>
                <span aria-hidden="true">◆</span> {f.pair}
                {f.setup && ` · ${f.setup}`}
              </button>
            );
          })}
        </div>
      </div>
    )}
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
    </>
  );

  const reflect = (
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
  );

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
            {moment && <span className={`moment__dot moment__type--${moment.type.toLowerCase()}`} aria-hidden="true" />} {moment ? momentLabel(moment) : day ? `New Moment · ${fmtDate(day)}` : 'New Moment'}
          </h2>
          <p className="section-sub">
            {moment ? `${moment.type} · ${fmtDate(momentDay(moment))}${time ? ` at ${time}` : ''}` : 'Capture it now in a few seconds. The reflection questions can wait for your daily review.'}
          </p>
        </div>
        <button className="icon-btn" onClick={close} aria-label="Close" disabled={sending}>
          <Icon name="x" size={14} />
        </button>
      </header>

      <div className="dialog__body moment">
        {!moment ? (
          <>
            {typePicker}
            {pairSetup}
            <div className="field">
              <span className="label">Screenshots</span>
              {shotPicker}
            </div>
            <TagPicker label="Key emotion or thought pattern" tone="neutral" options={EMOTIONS} value={emotions} onChange={setEmotions} />
            <label className="field">
              <span className="label">Thoughts and feelings</span>
              <textarea className="quick-log__input" rows={3} value={thoughts} onChange={(e) => setThoughts(e.target.value)} disabled={sending} />
            </label>
            {reflect}
          </>
        ) : (
          <>
            {/* The Moment as it developed, oldest first, then a box to add what's changed. */}
            <ol className="moment__thread">
              <li>
                <span className="moment__when num">{time ?? 'Start'}</span>
                <span>
                  {startFeelings.length > 0 && <span className="moment__feel">{startFeelings.join(', ')}</span>}
                  {moment.thoughts ?? <span className="muted">Logged as {moment.type}.</span>}
                </span>
              </li>
              {updates.map((u, i) => (
                <li key={i}>
                  <span className="moment__when num">{u.time}</span>
                  <span>
                    {u.emotions.length > 0 && <span className="moment__feel">{u.emotions.join(', ')}</span>}
                    {u.text}
                  </span>
                </li>
              ))}
            </ol>
            {services.live && <TradeImages trade={{ id: moment.id, source: moment.source, optional: {}, currency_pair: moment.pair ?? '', setup: momentLabel(moment) }} live />}

            <div className="moment__composer">
              <label className="field">
                <span className="label">What's changed?</span>
                <textarea
                  className="quick-log__input"
                  rows={2}
                  placeholder={moment.type === 'Watching' ? 'e.g. Swept the low, waiting for the close' : 'Add a note'}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={sending}
                />
              </label>
              <TagPicker label="How you feel now" tone="neutral" options={EMOTIONS} value={emotions} onChange={setEmotions} />
              {shotPicker}
            </div>

            {(moment.type === 'Took' || tradeId) && (
              <div className="field moment__trade">
                <span className="label">The trade it became</span>
                {linked ? (
                  <span className="moment__linked">
                    <a className="link" href={journalLink({ dims: { currency_pair: linked.currency_pair, setup: linked.setup }, from: linked.trade_date, to: linked.trade_date })} onClick={onClose}>
                      {linked.currency_pair} · {linked.setup} · {fmtDate(linked.trade_date)}
                    </a>
                    <span className={`num ${signTone(linked.result_r)}`}>{linked.optional.trade_status === 'open' ? 'Still open' : fmtR(linked.result_r)}</span>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => setTradeId(null)} disabled={sending}>
                      Unlink
                    </button>
                  </span>
                ) : tradeId ? (
                  <span className="small muted">Linked to a trade that isn't in Tradelens yet. Sync to see it.</span>
                ) : sameDay.length ? (
                  <span className="select">
                    <select value="" onChange={(e) => setTradeId(e.target.value || null)} disabled={sending} aria-label="Link to a trade">
                      <option value="">Link to a trade from {fmtDate(momentDay(moment))}…</option>
                      {sameDay.map((t) => (
                        <option key={t.id} value={t.source.recordId}>
                          {t.currency_pair} · {t.setup} · {fmtR(t.result_r)}
                        </option>
                      ))}
                    </select>
                    <Icon name="chevronDown" size={12} className="select__chevron" />
                  </span>
                ) : (
                  <span className="small muted">No trades logged on {fmtDate(momentDay(moment))} yet.</span>
                )}
              </div>
            )}

            {settleable(moment) && (
              <div className="field">
                <span className="label">How did it play out? (or settle it in the weekly review)</span>
                <div className="segmented" role="radiogroup" aria-label="How did it play out?">
                  {MOMENT_OUTCOMES.map((o) => (
                    <button key={o} type="button" role="radio" aria-checked={outcome === o} className={outcome === o ? 'is-active' : ''} onClick={() => setOutcome(outcome === o ? null : o)} disabled={sending}>
                      {o}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <details className="quick-log__more">
              <summary>Edit details</summary>
              {typePicker}
              {pairSetup}
              <label className="field">
                <span className="label">First thoughts</span>
                <textarea className="quick-log__input" rows={2} value={thoughts} onChange={(e) => setThoughts(e.target.value)} disabled={sending} />
              </label>
            </details>
            {reflect}
          </>
        )}

        {!services.live && shots.length > 0 && <span className="small muted">Demo data: screenshots aren't kept.</span>}
        {state.kind === 'error' && (
          <p className="notice notice--error" role="alert">
            <Icon name="alert" size={14} /> {state.message}
          </p>
        )}

        <div className="dialog__actions">
          {moment?.type === 'Watching' && (
            <>
              <button className="btn btn--ghost" onClick={() => saveAndClose({ type: 'Avoided', event: 'Let it go' })} disabled={sending}>
                Let it go
              </button>
              <button
                className="btn btn--ghost"
                onClick={() => void save({ type: 'Took', event: 'Took it' }).then((m) => m && onTookIt(m))}
                disabled={sending}
              >
                Took it
              </button>
            </>
          )}
          <button className="btn btn--primary" onClick={() => saveAndClose()} disabled={sending}>
            {sending ? (
              <>
                <Spinner /> Saving…
              </>
            ) : moment ? (
              note.trim() || shots.length ? 'Add update' : 'Save'
            ) : (
              'Save Moment'
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
}
