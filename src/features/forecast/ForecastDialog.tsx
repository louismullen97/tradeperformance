import { PairPicker } from '../../ui/PairPicker';
import { Fragment, useContext, useEffect, useRef, useState } from 'react';
import { NotesEditor, saveBody } from '../../ui/NotesEditor';
import { LessonsContext } from '../lab/saveLesson';
import { pulse } from '../../ui/motion';
import { BIASES, DAY_HEADING, updateHeading, type Bias, type Forecast, type ForecastImage } from '../../domain/forecast/forecast';
import { plainError } from '../../domain/plainError';
import type { ForecastStore } from '../../sources/http/forecasts';
import { fmtDate, Icon, Spinner } from '../../ui/primitives';
import { PageWindow } from '../../ui/PageWindow';
import { PhotoNotes } from '../../ui/PhotoNotes';
import { TagChip } from '../../ui/TagChip';
import { toShot, type Shot } from '../moments/MomentDialog';
import { expectedNews, groupByLocalDate, type NewsEvent } from '../../domain/news/types';
import { fetchNews } from '../../sources/news/newsClient';
import { ShareButton } from './ForecastPanels';

/** The day's red (high-impact) news, as on the Overview calendar: what the feed has, plus the projected jobs report beyond it. */
export function DayNews({ date, events: given }: { date: string; events?: NewsEvent[] }) {
  const [news, setNews] = useState<NewsEvent[] | null>(null);
  useEffect(() => {
    let live = true;
    void (given ? Promise.resolve({ events: given }) : fetchNews(date, date)).then(({ events }) => {
      const covered = events.reduce((m, e) => (e.datetime.slice(0, 10) > m ? e.datetime.slice(0, 10) : m), new Date().toLocaleDateString('en-CA'));
      if (live) setNews(groupByLocalDate([...events, ...expectedNews(date, date, covered)]).get(date) ?? []);
    });
    return () => void (live = false);
  }, [date, given]);
  if (!news) return null;
  return (
    <div className="forecast__news" aria-label="Red news">
      <span className="label">Red news</span>
      {news.length ? (
        news.map((n) => (
          <span key={n.id} className="forecast__news-item">
            <span className={`news-dot news-dot--inline ${n.expected ? 'news-dot--expected' : ''}`} aria-hidden="true" />
            {n.time && <span className="num">{n.time}</span>} <b>{n.currency}</b> {n.title}
            {n.expected && <span className="muted"> (expected)</span>}
          </span>
        ))
      ) : (
        <span className="muted small">None today</span>
      )}
    </div>
  );
}

/** Image URLs inside a notes doc (BlockNote blocks, nested ones too): charts pasted into the notes. */
export function docImageUrls(doc: unknown[] | undefined): string[] {
  type B = { type?: string; props?: { url?: string }; children?: unknown[] };
  return (doc ?? []).flatMap((b) => {
    const x = b as B;
    return [...(x.type === 'image' && x.props?.url ? [x.props.url] : []), ...docImageUrls(x.children)];
  });
}

/** Charts pasted into the notes, ready to send to Notion with the forecast so its page (and a published link) has them. `sent`: ones already there. */
async function docImages(doc: unknown[] | undefined, sent: unknown[] = []): Promise<Shot[]> {
  const old = new Set(docImageUrls(sent));
  const shots = await Promise.all(
    docImageUrls(doc).filter((u) => !old.has(u)).map(async (url) => {
      const blob = await (await fetch(url)).blob();
      return toShot(new File([blob], 'chart', { type: blob.type || 'image/png' }), 'forecast');
    }),
  );
  return shots;
}

interface Card {
  key: number;
  pair: string;
  bias: Bias | null;
  setups: string[];
  plan: string;
  shots: Shot[];
  /** Main rules ticked as a reminder; not saved. */
  ticked: string[];
}

/** Settings switch for the main-rules tick boxes on each pair. On unless turned off. */
const RULES_KEY = 'tradelens.forecast.mainRules';
export function ruleReminderOn(): boolean {
  try {
    return localStorage.getItem(RULES_KEY) !== 'off';
  } catch {
    return true;
  }
}
export function setRuleReminder(on: boolean) {
  try {
    localStorage.setItem(RULES_KEY, on ? 'on' : 'off');
  } catch {
    // Private mode: the default (on) applies.
  }
}
/** What pages need to show forecasts and open the pop-out. */
export interface ForecastAccess {
  store: ForecastStore;
  open: (date: string) => void;
  /** Goes up after each save, so pages re-read their forecasts. */
  version: number;
}
let nextKey = 0;
const pairName = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9/ ]+/g, '/');
const blank = (): Card => ({ key: nextKey++, pair: '', bias: null, setups: [], plan: '', shots: [], ticked: [] });
/** Where the formatted notes are kept in Tradelens; Notion has the plain text. */
const bodyId = (date: string, pair?: string) => `forecast:${date}:${pair ? pair.trim().toUpperCase() : 'day'}`;
/** Changes to a pair already saved: written over it in place on save. */
type Edit = Pick<Card, 'bias' | 'setups' | 'plan' | 'shots'>;
const filled = (c: Card) => !!(c.pair.trim() || c.plan.trim() || c.shots.length || c.setups.length || c.bias);

/**
 * The day's forecast, one card per pair: bias, the setups you're looking for, your plan and chart
 * screenshots. Opens as a page window; saving adds the pairs to the day's Forecast page in Notion
 * (pairs already there stay as they are), and closing saves first.
 */
export function ForecastDialog({ open, reveal, date, store, pairs, setups, mainRules = [], setupRules = {}, onClose, onSaved, onPopOut }: {
  open: boolean;
  reveal?: number;
  date: string;
  store: ForecastStore;
  /** Pairs and setups from the journal, offered as suggestions. */
  pairs: string[];
  setups: string[];
  /** Main rules from the Trading plan, shown per pair as a tick-box reminder. */
  mainRules?: string[];
  /** Each Trading plan setup's criteria (by lower-case setup name), ticked under the pair once that setup is picked. */
  setupRules?: Record<string, string[]>;
  onClose: () => void;
  onSaved: () => void;
  /** Opens this day in its own window; unsaved changes are saved first. */
  onPopOut?: () => void;
}) {
  const [existing, setExisting] = useState<Forecast | null | undefined>(undefined);
  const [cards, setCards] = useState<Card[]>(() => [blank()]);
  // -1 is the notes for the whole day.
  const [active, setActive] = useState<number | string>(-1);
  const [day, setDay] = useState<{ notes: string; shots: Shot[] }>({ notes: '', shots: [] });
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const sending = state.kind === 'sending';
  const saveRef = useRef<HTMLButtonElement>(null);
  const rulesOn = ruleReminderOn();
  const ruleGroups = (picked: string[]): [string, string[]][] => (rulesOn ? [['Main rules', mainRules], ...picked.map((x): [string, string[]] => [x, setupRules[x.toLowerCase()] ?? []])] : []);
  // Ticks on saved pairs, by place; like a new pair's, they're a checklist for now and aren't saved.
  const [savedTicks, setSavedTicks] = useState<Record<number, string[]>>({});
  const pages = useContext(LessonsContext)?.pages;
  // Formatted notes as typed, keyed by card (-1 is the day).
  const docs = useRef(new Map<number | string, unknown[]>());
  // Saved pairs being changed, by their place on the page; the saved day's notes once you edit them.
  const [edits, setEdits] = useState<Record<number, Edit>>({});
  const [dayEdited, setDayEdited] = useState(false);
  const [loads, setLoads] = useState(0);
  // Later notes in the day: changes to saved ones (by place), and the one being written now.
  const [updEdits, setUpdEdits] = useState<Record<number, { notes: string; shots: Shot[] }>>({});
  const [newUpdate, setNewUpdate] = useState<{ notes: string; shots: Shot[] } | null>(null);
  const updBody = (time: string) => bodyId(date, `update-${time}`);

  useEffect(() => {
    if (!open) return;
    // Each opening reads the page again, and the editors start from what's saved now (a new load = new editors).
    setExisting(undefined);
    setEdits({});
    setDayEdited(false);
    setUpdEdits({});
    setNewUpdate(null);
    // The saved day is edited where it is: its notes start in the day's editor.
    const show = (f: Forecast | null) => (setLoads((n) => n + 1), setExisting(f), setDay({ notes: f?.day?.notes ?? '', shots: [] }));
    // Shown at once from the last read, then read again; image links expire, so they're compared without them.
    const last = store.cached?.(date);
    const same = (a: Forecast | null | undefined, b: Forecast | null) => JSON.stringify(a ?? null, (k, v) => (k === 'url' ? undefined : v)) === JSON.stringify(b, (k, v) => (k === 'url' ? undefined : v));
    if (last !== undefined) show(last);
    let live = true;
    store.list(date, date, true).then((l) => {
      const f = l[0] ?? null;
      if (!live) return;
      if (last === undefined || (!same(last, f) && !dirtyRef.current)) show(f);
      // Same writing: just the fresh image links, without restarting the editors.
      else if (same(last, f)) setExisting(f);
    }, () => live && last === undefined && setExisting(null));
    return () => {
      live = false;
    };
  }, [open, date, store]);

  const reload = async () => {
    const f = (await store.list(date, date, true))[0] ?? null;
    setLoads((n) => n + 1);
    setExisting(f);
    setDay({ notes: f?.day?.notes ?? '', shots: [] });
  };
  const removeSaved = async (i: number, pair: string) => {
    if (!window.confirm(`Delete ${pair} from this forecast? Notion keeps it in the page's history.`)) return;
    // Changes are kept by each pair's place, which a delete shifts: save them first.
    if ((Object.keys(edits).length || dayEdited) && !(await persist())) return;
    setState({ kind: 'sending' });
    try {
      await store.removePair(date, i, pair);
      await reload();
      setState({ kind: 'idle' });
      onSaved();
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't delete that pair.") });
    }
  };
  const editSaved = (i: number, patch: Partial<Edit>) => {
    const p = existing!.pairs![i];
    setEdits((e) => ({ ...e, [i]: { ...(e[i] ?? { bias: p.bias, setups: p.setups, plan: p.plan, shots: [] }), ...patch } }));
  };
  const edit = (i: number, patch: Partial<Card>) => setCards((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const addFiles = async (i: number | string, files: Iterable<File>) => {
    try {
      const added = await Promise.all([...files].filter((f) => f.type.startsWith('image/')).map((f) => toShot(f, 'forecast')));
      if (i === 'nu') setNewUpdate((n) => n && { ...n, shots: [...n.shots, ...added].slice(0, 6) });
      else if (typeof i === 'string' && i[0] === 'u') {
        const k = +i.slice(1);
        setUpdEdits((m) => ({ ...m, [k]: { notes: m[k]?.notes ?? existing!.updates![k].notes, shots: [...(m[k]?.shots ?? []), ...added].slice(0, 6) } }));
      } else if (typeof i === 'string') editSaved(+i.slice(1), { shots: [...(edits[+i.slice(1)]?.shots ?? []), ...added].slice(0, 6) });
      else if (i < 0) (setDay((d) => ({ ...d, shots: [...d.shots, ...added].slice(0, 6) })), setDayEdited(true));
      else setCards((cs) => cs.map((c, j) => (j === i ? { ...c, shots: [...c.shots, ...added].slice(0, 6) } : c)));
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't add that screenshot.") });
    }
  };

  // One save at a time: Publish while Save is still sending waits for it rather than sending the same pairs again.
  const inflight = useRef<Promise<boolean> | null>(null);
  const persist = () => (inflight.current ??= write().finally(() => (inflight.current = null)));
  // Writes every change: saved pairs and the saved day in place, then new pairs (and a first day) added. True when it's all saved.
  const write = async (): Promise<boolean> => {
    const todo = cards.filter(filled);
    // Any spelling your journal uses: "EUR-AUD" is saved as "EUR/AUD" so the page reads back as that pair.
    const unnamed = todo.findIndex((c) => !/^[A-Z0-9/ ]{3,12}$/.test(pairName(c.pair)));
    const savedDay = !!existing?.day;
    const dayFilled = !savedDay && !!(day.notes.trim() || day.shots.length || docImageUrls(docs.current.get(-1)).length);
    const changed = Object.entries(edits);
    const updChanged = Object.entries(updEdits);
    const newFilled = !!newUpdate && !!(newUpdate.notes.trim() || newUpdate.shots.length || docImageUrls(docs.current.get('nu')).length);
    if (!todo.length && !dayFilled && !changed.length && !updChanged.length && !newFilled && !(savedDay && dayEdited)) return (setState({ kind: 'error', message: 'Write about the day or add a pair first.' }), false);
    if (unnamed >= 0) return (setState({ kind: 'error', message: 'Each forecast needs its pair, e.g. EURUSD.' }), false);
    setState({ kind: 'sending' });
    try {
      const inline = async (key: number | string, shots: Shot[], sent?: string) => [...shots, ...(await docImages(docs.current.get(key), sent ? (pages?.get(sent)?.doc ?? []) : []))].map(({ preview: _p, ...img }) => img);
      for (const [k, e] of changed) {
        const p = existing!.pairs![+k];
        await store.update(date, { index: +k, pair: p.pair }, { bias: e.bias, setups: e.setups, text: e.plan.trim(), images: await inline(`p${k}`, e.shots, bodyId(date, p.pair)) });
        const d = docs.current.get(`p${k}`);
        if (d) saveBody(pages, bodyId(date, p.pair), d, e.plan.trim());
      }
      if (savedDay && dayEdited) {
        await store.update(date, { day: true }, { text: day.notes.trim(), images: await inline(-1, day.shots, bodyId(date)) });
        const d = docs.current.get(-1);
        if (d) saveBody(pages, bodyId(date), d, day.notes.trim());
      }
      for (const [k, u] of updChanged) {
        const time = existing!.updates![+k].time;
        await store.update(date, { update: +k }, { text: u.notes.trim(), images: await inline(`u${k}`, u.shots, updBody(time)) });
        const d = docs.current.get(`u${k}`);
        if (d) saveBody(pages, updBody(time), d, u.notes.trim());
      }
      const time = new Date().toTimeString().slice(0, 5);
      if (todo.length || dayFilled || newFilled)
        await store.save(
          date,
          await Promise.all(todo.map(async (c) => ({ pair: pairName(c.pair), bias: c.bias, setups: c.setups, plan: c.plan.trim(), images: await inline(c.key, c.shots) }))),
          dayFilled ? { notes: day.notes.trim(), images: await inline(-1, day.shots) } : undefined,
          newFilled ? { time, notes: newUpdate!.notes.trim(), images: await inline('nu', newUpdate!.shots) } : undefined,
        );
      const nu = docs.current.get('nu');
      if (newFilled && nu) saveBody(pages, updBody(time), nu, newUpdate!.notes.trim());
      const day0 = docs.current.get(-1);
      if (dayFilled && day0) saveBody(pages, bodyId(date), day0, day.notes.trim());
      for (const c of todo) {
        const d = docs.current.get(c.key);
        if (d && c.plan.trim()) saveBody(pages, bodyId(date, c.pair), d, c.plan.trim());
      }
      docs.current.clear();
      setCards([blank()]);
      setEdits({});
      setDayEdited(false);
      setUpdEdits({});
      setNewUpdate(null);
      setState({ kind: 'idle' });
      onSaved();
      return true;
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't save the forecast.") });
      return false;
    }
  };
  const save = async () => {
    if (!(await persist())) return;
    await pulse(saveRef.current);
    setDay({ notes: '', shots: [] });
    setActive(-1);
    onClose();
  };
  // Publishing shows what's on screen: unsaved changes are saved first, then the page is read again.
  const publish = async (on: boolean) => {
    if (on && dirty) {
      if (!(await persist())) throw new Error('Save the forecast first, then publish it.');
      await reload();
    }
    return store.share!(date, on);
  };
  // Red and Esc save first when there's something to save.
  const dirty = cards.some(filled) || Object.keys(edits).length > 0 || Object.keys(updEdits).length > 0 || !!(newUpdate && (newUpdate.notes.trim() || newUpdate.shots.length)) || (existing?.day ? dayEdited : !!day.notes.trim() || day.shots.length > 0);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const closeWindow = () => {
    if (sending) return;
    if (dirty) void save();
    else onClose();
  };

  return (
    <PageWindow open={open} reveal={reveal} title={`Forecast · ${fmtDate(date)}`} status={sending ? 'Saving…' : state.kind === 'error' ? 'Not saved' : dirty ? 'Edited' : undefined} onClose={closeWindow}
      tools={
        <>
          {onPopOut && (
            <button type="button" className="btn btn--ghost btn--sm page-popout-btn" title="Open in its own window, to keep beside your charts" disabled={sending} onClick={() => void (async () => (!dirty || (await persist())) && onPopOut())()}>
              <Icon name="external" size={12} /> Pop out
            </button>
          )}
          {store.share && (dirty || (existing && (existing.pairs?.length || existing.day))) && <ShareButton key={existing?.id ?? 'new'} share={publish} published={!!existing?.published} />}
        </>
      }
    >
      {/* A pasted chart goes to the pair you're working on. */}
      <div className="moment-page" onPaste={(e) => e.clipboardData.files.length && void addFiles(active, e.clipboardData.files)}>
        <article className="moment-page__sheet forecast">
          <p className="moment-page__date">{fmtDate(date)}</p>
          <h2 className="moment-page__title">Forecast</h2>
          <p className="muted small">Start with the day as a whole, then one section per pair you're watching. Tag the setups you're waiting for, so your reviews can show what you took, missed and avoided.</p>
          {open && <DayNews date={date} />}

          {existing === undefined && open && <p className="muted small"><Spinner /> Checking for a forecast already saved…</p>}
          {existing !== undefined && (
            <details className="forecast-page__pair forecast__fold" open={!(existing?.updates?.length || newUpdate)} onFocus={() => setActive(-1)}>
              <summary>
                <h3>{DAY_HEADING}</h3>
              </summary>
              <NotesEditor
                key={`day-${date}-${loads}-${cards[0].key}`}
                bodyId={existing?.day ? bodyId(date) : undefined}
                text={day.notes}
                autosave={false}
                placeholder="Write freely: news, sessions, the dollar, how you feel going in. Paste photos straight in."
                onChange={(notes, doc) => (docs.current.set(-1, doc), setDay((d) => ({ ...d, notes })), setDayEdited(true))}
                editable={!sending}
              />
              {existing?.day && <Charts images={existing.day.images} count={existing.day.charts} />}
              <PhotoNotes shots={day.shots} onChange={(shots) => (setDay((d) => ({ ...d, shots })), setDayEdited(true))} onFiles={(f) => void addFiles(-1, f)} disabled={sending} />
            </details>
          )}
          {/* The day as it moves: each update folds away once a newer one is written. */}
          {existing?.updates?.map((u, i, all) => (
            <details key={`${loads}-u${i}`} className="forecast-page__pair forecast__fold" open={i === all.length - 1 && !newUpdate} onFocus={() => setActive(`u${i}`)}>
              <summary>
                <h3>{updateHeading(u.time)}</h3>
              </summary>
              <NotesEditor
                bodyId={updBody(u.time)}
                text={u.notes}
                autosave={false}
                editable={!sending}
                onChange={(notes, doc) => (docs.current.set(`u${i}`, doc), setUpdEdits((m) => ({ ...m, [i]: { notes, shots: m[i]?.shots ?? [] } })))}
              />
              <Charts images={u.images} count={u.charts} />
              <PhotoNotes shots={updEdits[i]?.shots ?? []} onChange={(shots) => setUpdEdits((m) => ({ ...m, [i]: { notes: m[i]?.notes ?? u.notes, shots } }))} onFiles={(f) => void addFiles(`u${i}`, f)} disabled={sending} />
            </details>
          ))}
          {newUpdate ? (
            <section className="forecast-page__pair" onFocus={() => setActive('nu')}>
              <h3>Update · now</h3>
              <NotesEditor text="" autosave={false} editable={!sending} placeholder="What's changed? Paste a chart straight in." onChange={(notes, doc) => (docs.current.set('nu', doc), setNewUpdate((n) => n && { ...n, notes }))} />
              <PhotoNotes shots={newUpdate.shots} onChange={(shots) => setNewUpdate((n) => n && { ...n, shots })} onFiles={(f) => void addFiles('nu', f)} disabled={sending} />
            </section>
          ) : (
            existing && (existing.day || existing.pairs?.length) ? (
              <button type="button" className="btn btn--sm btn--pill forecast__more" onClick={() => (setNewUpdate({ notes: '', shots: [] }), setActive('nu'))} disabled={sending} title="A later note in the day, with the time; earlier notes fold away">
                + Update
              </button>
            ) : null
          )}

          {existing && (existing.pairs?.length || existing.day) ? (
            <div className="forecast__existing">
              {existing.pairs?.map((p, i) => {
                const e = edits[i];
                const bias = e ? e.bias : p.bias;
                return (
                  <details key={`${loads}-${i}`} className="forecast__saved" open onFocus={() => setActive(`p${i}`)}>
                    <summary>
                      <span className="strong">{p.pair}</span>
                      {bias && <span className={`forecast__bias forecast__bias--${bias.toLowerCase()}`}>{bias}</span>}
                      <button type="button" className="icon-btn forecast__delete" aria-label={`Delete ${p.pair} from this forecast`} title="Delete pair" disabled={sending} onClick={(ev) => (ev.preventDefault(), void removeSaved(i, p.pair))}>
                        <Icon name="x" size={14} />
                      </button>
                    </summary>
                    <fieldset className="forecast__saved-body" disabled={sending}>
                      <div className="forecast-page__tags">
                        <span className="moment-page__group" role="radiogroup" aria-label={`Bias for ${p.pair}`}>
                          {BIASES.map((b) => (
                            <button key={b} type="button" role="radio" aria-checked={bias === b} className={`tag-toggle tag-toggle--neutral ${bias === b ? 'is-active' : ''}`} onClick={() => editSaved(i, { bias: bias === b ? null : b })}>
                              {b}
                            </button>
                          ))}
                        </span>
                        <TagChip label="Setups you're looking for" empty="+ Setups" options={setups} value={e ? e.setups : p.setups} onChange={(v) => editSaved(i, { setups: v })} />
                      </div>
                      <RuleTicks label={p.pair} groups={ruleGroups(e ? e.setups : p.setups)} ticked={savedTicks[i] ?? []} onChange={(t) => setSavedTicks((m) => ({ ...m, [i]: t }))} />
                      <NotesEditor bodyId={bodyId(date, p.pair)} text={p.plan} autosave={false} placeholder="Levels, what you need to see, where you're out." onChange={(plan, doc) => (docs.current.set(`p${i}`, doc), editSaved(i, { plan }))} />
                      <Charts images={p.images} count={p.charts} />
                      <PhotoNotes shots={e?.shots ?? []} onChange={(shots) => editSaved(i, { shots })} onFiles={(f) => void addFiles(`p${i}`, f)} disabled={sending} />
                    </fieldset>
                  </details>
                );
              })}
              {existing.url && (
                <a className="link small" href={existing.url} target="_blank" rel="noreferrer">
                  Open in Notion <Icon name="arrowRight" size={12} />
                </a>
              )}
            </div>
          ) : null}


          {cards.map((c, i) => (
            <fieldset key={c.key} className="forecast-page__pair" onFocus={() => setActive(i)} disabled={sending}>
              <div className="forecast-page__tags">
                <div className="moment-page__pair">
                  <PairPicker value={c.pair} options={pairs} onChange={(p) => edit(i, { pair: p.toUpperCase() })} />
                </div>
                <span className="moment-page__group" role="radiogroup" aria-label={`Bias for ${c.pair || `pair ${i + 1}`}`}>
                  {BIASES.map((b) => (
                    <button key={b} type="button" role="radio" aria-checked={c.bias === b} className={`tag-toggle tag-toggle--neutral ${c.bias === b ? 'is-active' : ''}`} onClick={() => edit(i, { bias: c.bias === b ? null : b })}>
                      {b}
                    </button>
                  ))}
                </span>
                <TagChip label="Setups you're looking for" empty="+ Setups" options={setups} value={c.setups} onChange={(v) => edit(i, { setups: v })} />
                {cards.length > 1 && (
                  <button type="button" className="icon-btn forecast-page__remove" aria-label={`Remove ${c.pair || `pair ${i + 1}`}`} onClick={() => setCards((cs) => cs.filter((x) => x !== c))}>
                    <Icon name="x" size={14} />
                  </button>
                )}
              </div>
              <RuleTicks label={c.pair || `pair ${i + 1}`} groups={ruleGroups(c.setups)} ticked={c.ticked} onChange={(ticked) => edit(i, { ticked })} />
              <h3>Notes</h3>
              <NotesEditor
                text={c.plan}
                autosave={false}
                placeholder="Write freely: levels, what you need to see, where you're out. Paste photos straight in."
                onChange={(plan, doc) => (docs.current.set(c.key, doc), edit(i, { plan }))}
              />
              <PhotoNotes shots={c.shots} onChange={(shots) => edit(i, { shots })} onFiles={(f) => void addFiles(i, f)} disabled={sending} />
            </fieldset>
          ))}
          <button type="button" className="btn btn--primary btn--sm btn--pill forecast__more" onClick={() => (setCards((cs) => [...cs, blank()]), setActive(cards.length))} disabled={sending}>
            + Add pair
          </button>

          {state.kind === 'error' && (
            <p className="notice notice--error" role="alert">
              <Icon name="alert" size={14} /> {state.message}
            </p>
          )}
        </article>
        <footer className="moment-page__foot">
          <button ref={saveRef} className="btn btn--primary btn--sm" onClick={() => void save()} disabled={sending}>
            {sending ? (
              <>
                <Spinner /> Saving…
              </>
            ) : (
              'Save forecast'
            )}
          </button>
        </footer>
      </div>
    </PageWindow>
  );
}

/** The Trading plan as a checklist for one pair: Main rules, then each picked setup's criteria. Turned off in Settings. */
function RuleTicks({ label, groups, ticked, onChange }: { label: string; groups: [string, string[]][]; ticked: string[]; onChange: (t: string[]) => void }) {
  const shown = groups.filter(([, r]) => r.length);
  if (!shown.length) return null;
  return (
    <div className="forecast-page__rules" role="group" aria-label={`Trading plan for ${label}`}>
      {shown.map(([title, rules]) => (
        <Fragment key={title}>
          <span className="label">{title}</span>
          {rules.map((r) => {
            const k = `${title}\u0000${r}`;
            return (
              <label key={k} className="small">
                <input type="checkbox" checked={ticked.includes(k)} onChange={(ev) => onChange(ev.target.checked ? [...ticked, k] : ticked.filter((x) => x !== k))} /> {r}
              </label>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}

/** Saved charts as pictures with their notes; just the count when there are no links (demo mode). */
function Charts({ images, count }: { images?: ForecastImage[]; count?: number }) {
  if (images?.length)
    return (
      <div className="photos">
        {images.map((img, i) => (
          <figure key={img.url} className="photos__item">
            <img src={img.url} alt={img.name ?? `Chart ${i + 1}`} loading="lazy" />
            {img.name && <figcaption className="photos__caption">{img.name}</figcaption>}
          </figure>
        ))}
      </div>
    );
  return count ? <p className="muted small">{count} chart{count === 1 ? '' : 's'}</p> : null;
}
