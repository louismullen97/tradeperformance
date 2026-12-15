import { PairPicker } from '../../ui/PairPicker';
import { useContext, useEffect, useRef, useState } from 'react';
import { NotesEditor, saveBody } from '../../ui/NotesEditor';
import { LessonsContext } from '../lab/saveLesson';
import { pulse } from '../../ui/motion';
import { BIASES, DAY_HEADING, type Bias, type Forecast, type ForecastImage } from '../../domain/forecast/forecast';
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

/** Charts pasted into the notes, ready to send to Notion with the forecast so its page (and a published link) has them. */
async function docImages(doc: unknown[] | undefined): Promise<Shot[]> {
  const shots = await Promise.all(
    docImageUrls(doc).map(async (url) => {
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
const filled = (c: Card) => !!(c.pair.trim() || c.plan.trim() || c.shots.length || c.setups.length || c.bias);

/**
 * The day's forecast, one card per pair: bias, the setups you're looking for, your plan and chart
 * screenshots. Opens as a page window; saving adds the pairs to the day's Forecast page in Notion
 * (pairs already there stay as they are), and closing saves first.
 */
export function ForecastDialog({ open, reveal, date, store, pairs, setups, mainRules = [], onClose, onSaved }: {
  open: boolean;
  reveal?: number;
  date: string;
  store: ForecastStore;
  /** Pairs and setups from the journal, offered as suggestions. */
  pairs: string[];
  setups: string[];
  /** Main rules from the Trading plan, shown per pair as a tick-box reminder. */
  mainRules?: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [existing, setExisting] = useState<Forecast | null | undefined>(undefined);
  const [cards, setCards] = useState<Card[]>(() => [blank()]);
  // -1 is the notes for the whole day.
  const [active, setActive] = useState(-1);
  const [day, setDay] = useState<{ notes: string; shots: Shot[] }>({ notes: '', shots: [] });
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const sending = state.kind === 'sending';
  const saveRef = useRef<HTMLButtonElement>(null);
  const rules = ruleReminderOn() ? mainRules : [];
  const pages = useContext(LessonsContext)?.pages;
  // Formatted notes as typed, keyed by card (-1 is the day).
  const docs = useRef(new Map<number, unknown[]>());

  useEffect(() => {
    if (!open) return;
    store.list(date, date, true).then((l) => setExisting(l[0] ?? null), () => setExisting(null));
  }, [open, date, store]);

  const removeSaved = async (i: number, pair: string) => {
    if (!window.confirm(`Delete ${pair} from this forecast? Notion keeps it in the page's history.`)) return;
    setState({ kind: 'sending' });
    try {
      await store.removePair(date, i, pair);
      setExisting(await store.list(date, date, true).then((l) => l[0] ?? null));
      setState({ kind: 'idle' });
      onSaved();
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't delete that pair.") });
    }
  };
  const edit = (i: number, patch: Partial<Card>) => setCards((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const addFiles = async (i: number, files: Iterable<File>) => {
    try {
      const added = await Promise.all([...files].filter((f) => f.type.startsWith('image/')).map((f) => toShot(f, 'forecast')));
      if (i < 0) setDay((d) => ({ ...d, shots: [...d.shots, ...added].slice(0, 6) }));
      else setCards((cs) => cs.map((c, j) => (j === i ? { ...c, shots: [...c.shots, ...added].slice(0, 6) } : c)));
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't add that screenshot.") });
    }
  };

  const save = async () => {
    const todo = cards.filter(filled);
    // Any spelling your journal uses: "EUR-AUD" is saved as "EUR/AUD" so the page reads back as that pair.
    const unnamed = todo.findIndex((c) => !/^[A-Z0-9/ ]{3,12}$/.test(pairName(c.pair)));
    const dayFilled = !!(day.notes.trim() || day.shots.length || docImageUrls(docs.current.get(-1)).length);
    if (!todo.length && !dayFilled) return setState({ kind: 'error', message: 'Write about the day or add a pair first.' });
    if (unnamed >= 0) return setState({ kind: 'error', message: 'Each forecast needs its pair, e.g. EURUSD.' });
    setState({ kind: 'sending' });
    try {
      const inline = async (key: number, shots: Shot[]) => [...shots, ...(await docImages(docs.current.get(key)))].map(({ preview: _p, ...img }) => img);
      await store.save(
        date,
        await Promise.all(todo.map(async (c) => ({ pair: pairName(c.pair), bias: c.bias, setups: c.setups, plan: c.plan.trim(), images: await inline(c.key, c.shots) }))),
        dayFilled ? { notes: day.notes.trim(), images: await inline(-1, day.shots) } : undefined,
      );
      const day0 = docs.current.get(-1);
      if (dayFilled && day0 && !existing?.day) saveBody(pages, bodyId(date), day0, day.notes.trim());
      for (const c of todo) {
        const d = docs.current.get(c.key);
        if (d && c.plan.trim()) saveBody(pages, bodyId(date, c.pair), d, c.plan.trim());
      }
      docs.current.clear();
      await pulse(saveRef.current);
      setCards([blank()]);
      setDay({ notes: '', shots: [] });
      setActive(-1);
      setState({ kind: 'idle' });
      onSaved();
      onClose();
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't save the forecast.") });
    }
  };
  // Red and Esc save first when there's something to save.
  const dirty = cards.some(filled) || !!day.notes.trim() || day.shots.length > 0;
  const closeWindow = () => {
    if (sending) return;
    if (dirty) void save();
    else onClose();
  };

  return (
    <PageWindow open={open} reveal={reveal} title={`Forecast · ${fmtDate(date)}`} status={sending ? 'Saving…' : state.kind === 'error' ? 'Not saved' : dirty ? 'Edited' : undefined} onClose={closeWindow}
      tools={store.share && existing && (existing.pairs?.length || existing.day) ? <ShareButton key={existing.id} share={(on) => store.share!(date, on)} published={!!existing.published} /> : undefined}
    >
      {/* A pasted chart goes to the pair you're working on. */}
      <div className="moment-page" onPaste={(e) => e.clipboardData.files.length && void addFiles(active, e.clipboardData.files)}>
        <article className="moment-page__sheet forecast">
          <p className="moment-page__date">{fmtDate(date)}</p>
          <h2 className="moment-page__title">Forecast</h2>
          <p className="muted small">Start with the day as a whole, then one section per pair you're watching. Tag the setups you're waiting for, so your reviews can show what you took, missed and avoided.</p>
          {open && <DayNews date={date} />}

          {existing === undefined && open && <p className="muted small"><Spinner /> Checking for a forecast already saved…</p>}
          {existing && (existing.pairs?.length || existing.day) ? (
            <div className="forecast__existing">
              <span className="label">Already forecast</span>
              {existing.day && (
                <details className="forecast__saved" open>
                  <summary><span className="strong">{DAY_HEADING}</span></summary>
                  {existing.day.notes ? <NotesEditor bodyId={bodyId(date)} text={existing.day.notes} editable={false} /> : <p className="muted small">No notes written.</p>}
                  <Charts images={existing.day.images} count={existing.day.charts} />
                </details>
              )}
              {existing.pairs?.map((p, i) => (
                <details key={i} className="forecast__saved" open>
                  <summary>
                    <span className="strong">{p.pair}</span>
                    {p.bias && <span className={`forecast__bias forecast__bias--${p.bias.toLowerCase()}`}>{p.bias}</span>}
                    {p.setups.length > 0 && <span className="muted small">{p.setups.join(', ')}</span>}
                    <button type="button" className="icon-btn forecast__delete" aria-label={`Delete ${p.pair} from this forecast`} title="Delete pair" disabled={sending} onClick={(e) => (e.preventDefault(), void removeSaved(i, p.pair))}>
                      <Icon name="x" size={14} />
                    </button>
                  </summary>
                  {p.plan ? <NotesEditor bodyId={bodyId(date, p.pair)} text={p.plan} editable={false} /> : <p className="muted small">No plan written.</p>}
                  <Charts images={p.images} count={p.charts} />
                </details>
              ))}
              {existing.url && (
                <a className="link small" href={existing.url} target="_blank" rel="noreferrer">
                  Open in Notion <Icon name="arrowRight" size={12} />
                </a>
              )}
            </div>
          ) : null}

          <section className="forecast-page__pair" onFocus={() => setActive(-1)}>
            <h3>{existing?.day ? 'Add to the day' : DAY_HEADING}</h3>
            <NotesEditor
              key={`day-${date}-${existing?.day ? 'add' : 'new'}-${cards[0].key}`}
              text={day.notes}
              autosave={false}
              placeholder="Write freely: news, sessions, the dollar, how you feel going in. Paste photos straight in."
              onChange={(notes, doc) => (docs.current.set(-1, doc), setDay((d) => ({ ...d, notes })))}
              editable={!sending}
            />
            <PhotoNotes shots={day.shots} onChange={(shots) => setDay((d) => ({ ...d, shots }))} onFiles={(f) => void addFiles(-1, f)} disabled={sending} />
          </section>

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
              {rules.length > 0 && (
                <div className="forecast-page__rules" role="group" aria-label={`Main rules for ${c.pair || `pair ${i + 1}`}`}>
                  <span className="label">Main rules</span>
                  {rules.map((r) => (
                    <label key={r} className="small">
                      <input type="checkbox" checked={c.ticked.includes(r)} onChange={(e) => edit(i, { ticked: e.target.checked ? [...c.ticked, r] : c.ticked.filter((x) => x !== r) })} /> {r}
                    </label>
                  ))}
                </div>
              )}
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

/** Saved charts as pictures with their notes; just the count when there are no links (demo mode). */
function Charts({ images, count }: { images?: ForecastImage[]; count?: number }) {
  if (images?.length)
    return (
      <div className="photos">
        {images.map((img, i) => (
          <figure key={img.url} className="photos__item">
            <a href={img.url} target="_blank" rel="noreferrer" aria-label={`Open chart ${i + 1}`}>
              <img src={img.url} alt={img.name ?? `Chart ${i + 1}`} loading="lazy" />
            </a>
            {img.name && <figcaption className="photos__caption">{img.name}</figcaption>}
          </figure>
        ))}
      </div>
    );
  return count ? <p className="muted small">{count} chart{count === 1 ? '' : 's'}</p> : null;
}
