import { useEffect, useMemo, useState } from 'react';
import { RULE_MIN, ruleSample, topicTrades, tradeTagNames, type Source, type Stat } from '../../domain/lessons/topicTrades';
import type { StandardTrade } from '../../domain/trades/types';
import { tradeStatus } from '../../domain/trades/status';
import { addCollection, ARCHIVE, loadShelf, saveShelf, SHELF_EVENT } from '../../domain/lessons/collections';
import type { PageStore } from '../../sources/http/pages';
import { PageWindow } from '../../ui/PageWindow';
import { fmtDate, fmtR, fmtWinRate, Icon, signTone } from '../../ui/primitives';
import { TagSearch } from '../../ui/TagSearch';
import { TradeWindow } from '../journal/TradeWindow';
import { useParked } from '../review/QuarterGaps';

const LINKS_ID = 'topics:links';
type Link = { tags: string[]; pinned: string[] };
const SOURCE_LABEL: Record<Source, string> = { taken: 'Taken', missed: 'Missed', backtest: 'Backtest' };
const line = (s: Stat) => (s.n ? `${s.n} trade${s.n === 1 ? '' : 's'} · ${fmtWinRate(s.winRate)} win · ${fmtR(s.avgR)}` : 'none');

/** Which trade tags each Knowledge topic stands for, and its pinned example trades. Synced like pages. */
function useTopicLink(store: PageStore, key: string) {
  const [, bump] = useState(0);
  useEffect(() => store.subscribe(() => bump((n) => n + 1)), [store]);
  const all = () => (store.get(LINKS_ID)?.props.links as Record<string, Link> | undefined) ?? {};
  const link = all()[key] ?? { tags: [], pinned: [] };
  const set = (patch: Partial<Link>) => store.save({ id: LINKS_ID, kind: 'body', title: '', type: 'topic-links', day: new Date().toISOString().slice(0, 10), doc: [], text: '', props: { links: { ...all(), [key]: { ...link, ...patch } } } });
  return { link, set };
}

export interface TopicItem {
  key: string;
  kind: 'page' | 'lesson' | 'clip';
  title: string;
  sub: string;
  open: () => void;
}

/** One topic on one page: what you've learned about it (pages, lessons, clips) and the trades that carry its tags. */
export function TopicWindow({ store, id, topic, trades, items, live, onClose }: { store: PageStore; id: string; topic: string; trades: StandardTrade[]; items: TopicItem[]; live: boolean; onClose: () => void }) {
  const { link, set } = useTopicLink(store, id);
  const { park } = useParked(store);
  const tagOptions = useMemo(() => tradeTagNames(trades), [trades]);
  const r = useMemo(() => topicTrades(trades, link.tags, link.pinned), [trades, link.tags, link.pinned]);
  const [shown, setShown] = useState<StandardTrade | null>(null);
  const [rule, setRule] = useState('');
  const [parked, setParked] = useState(false);
  const sample = ruleSample(r.evidence);
  const sources = (['taken', 'backtest', 'missed'] as const).filter((s) => r.evidence[s].with.n);
  const summary = sources.map((s) => `${SOURCE_LABEL[s]}: ${line(r.evidence[s].with)} (without: ${line(r.evidence[s].without)})`).join('; ');

  return (
    <PageWindow open title={`Topic · ${topic}`} onClose={onClose}>
      <div className="topic-view">
        <h2 className="topic-view__title">{topic}</h2>
        <TagSearch label="Trade tags this topic stands for" options={tagOptions} recent={[]} value={link.tags} onChange={(tags) => set({ tags })} />
        {link.tags.length === 0 && (
          <p className="small muted">Pick the trade tag (or tags) you log when this shows up, e.g. "Low test". Taurus then shows how those trades did with vs without it, and you can propose a rule from it.</p>
        )}
        {link.tags.length > 0 && (
          <section className="topic-view__evidence" aria-label="Evidence">
            {sources.length ? (
              sources.map((s) => {
                const e = r.evidence[s];
                return (
                  <div key={s} className="topic-view__stat">
                    <span className="label">{SOURCE_LABEL[s]}</span>
                    <span>
                      <strong className={signTone(e.with.avgR ?? 0)}>{fmtWinRate(e.with.winRate)}</strong> win · {fmtR(e.with.avgR)} · {e.with.n} trade{e.with.n === 1 ? '' : 's'}
                    </span>
                    <span className="small muted">without: {line(e.without)}</span>
                  </div>
                );
              })
            ) : (
              <p className="small muted">No trades carry these tags yet.</p>
            )}
            {r.management && <p className="small muted">These are management tags (read during the trade), so the rule they support is a management rule.</p>}
          </section>
        )}

        {items.length > 0 && (
          <section>
            <h3 className="label">What you've learned</h3>
            <ul className="topic-view__list">
              {items.map((i) => (
                <li key={i.key}>
                  <button type="button" className="topic-view__row" onClick={i.open}>
                    <Icon name={i.kind === 'clip' ? 'video' : i.kind === 'lesson' ? 'book' : 'file'} size={14} />
                    <span className="strong">{i.title}</span>
                    <span className="small muted">{i.sub}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {r.trades.length > 0 && (
          <section>
            <h3 className="label">Trades ({r.trades.length})</h3>
            <ul className="topic-view__list">
              {r.trades.slice(0, 60).map((t) => {
                const pin = link.pinned.includes(t.id);
                return (
                  <li key={t.id} className="topic-view__trade">
                    <button type="button" className="topic-view__row" onClick={() => setShown(t)}>
                      <span className="small muted">{fmtDate(t.trade_date.slice(0, 10))}</span>
                      <span className="strong">{t.currency_pair}</span>
                      <span className="small">{t.setup}</span>
                      <span className="small muted">{SOURCE_LABEL[tradeStatus(t) as Source] ?? ''}</span>
                      <span className={`num ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</span>
                    </button>
                    <button type="button" className={`btn btn--sm btn--ghost ${pin ? 'is-active' : ''}`} aria-pressed={pin} title={pin ? 'Unpin' : 'Pin as a best example'} onClick={() => set({ pinned: pin ? link.pinned.filter((x) => x !== t.id) : [...link.pinned, t.id] })}>
                      {pin ? '★' : '☆'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {link.tags.length > 0 && (
          <form
            className="topic-view__rule"
            onSubmit={(e) => {
              e.preventDefault();
              if (!rule.trim()) return;
              const early = sample < RULE_MIN ? ` (early: ${sample} trade${sample === 1 ? '' : 's'})` : '';
              park(`${rule.trim()}${early}${summary ? ` · ${summary}` : ''}`.slice(0, 600), `Knowledge · ${topic}`, r.management ? 'management' : 'entry');
              setRule('');
              setParked(true);
            }}
          >
            <label className="label" htmlFor="topic-rule">
              Propose as a {r.management ? 'management' : 'trading plan'} rule
            </label>
            <span className="small muted">
              {sample >= RULE_MIN ? `${sample} taken and backtested trades behind it.` : `Only ${sample} taken and backtested trade${sample === 1 ? '' : 's'} so far: it will be marked early.`} It's parked for the quarterly review with these numbers, not changed now.
            </span>
            <div className="park-idea__row">
              <input id="topic-rule" className="input" value={rule} placeholder={r.management ? `e.g. When ${topic.toLowerCase()} show, hold for target` : `e.g. Only take it with ${topic.toLowerCase()}`} onChange={(e) => (setRule(e.target.value), setParked(false))} />
              <button className="btn btn--primary" type="submit" disabled={!rule.trim()}>
                Park as rule
              </button>
            </div>
            {parked && (
              <span className="small" role="status">
                Parked ✓ for the quarterly review
              </span>
            )}
          </form>
        )}
      </div>
      {shown && <TradeWindow trade={shown} live={live} onClose={() => setShown(null)} />}
    </PageWindow>
  );
}

/** Journal: put this trade into Knowledge topics (the sub-folders of each collection). It shows in the topic's Trades, pinned. */
export function TradeTopics({ store, tradeId }: { store: PageStore; tradeId: string }) {
  const [, bump] = useState(0);
  useEffect(() => store.subscribe(() => bump((n) => n + 1)), [store]);
  useEffect(() => {
    const on = () => bump((n) => n + 1);
    window.addEventListener(SHELF_EVENT, on);
    return () => window.removeEventListener(SHELF_EVENT, on);
  }, []);
  const [draft, setDraft] = useState<{ in: string | null; name: string }>({ in: null, name: '' });
  const shelf = loadShelf();
  const cats = (shelf?.collections ?? []).filter((c) => !c.parent && c.id !== ARCHIVE);
  const topics = (shelf?.collections ?? []).filter((c) => c.parent);
  const links = (store.get(LINKS_ID)?.props.links as Record<string, Link> | undefined) ?? {};
  const inTopic = topics.filter((c) => links[c.id]?.pinned?.includes(tradeId));
  const pin = (id: string, on: boolean) => {
    const l = links[id] ?? { tags: [], pinned: [] };
    const pinned = on ? [...new Set([...(l.pinned ?? []), tradeId])] : (l.pinned ?? []).filter((x) => x !== tradeId);
    store.save({ id: LINKS_ID, kind: 'body', title: '', type: 'topic-links', day: new Date().toISOString().slice(0, 10), doc: [], text: '', props: { links: { ...links, [id]: { ...l, pinned } } } });
  };
  const catName = (id?: string) => cats.find((c) => c.id === id)?.name ?? '';
  // A topic made from here goes into Knowledge as a sub-folder of the chosen collection.
  const create = () => {
    const name = draft.name.trim().slice(0, 60);
    if (shelf && name && draft.in) {
      const same = topics.find((c) => c.parent === draft.in && c.name.toLowerCase() === name.toLowerCase());
      let id = same?.id;
      if (!id) {
        const made = addCollection(shelf, name, draft.in);
        saveShelf(made.shelf);
        window.dispatchEvent(new Event(SHELF_EVENT));
        id = made.id;
      }
      pin(id, true);
    }
    setDraft({ in: null, name: '' });
  };
  if (!cats.length) return <p className="small muted trade-topics">Make a collection in Lab › Knowledge to add trades to topics.</p>;
  return (
    <div className="trade-topics" role="group" aria-label="Knowledge topics">
      <span className="eyebrow">Topics</span>
      {inTopic.map((c) => (
        <span key={c.id} className="tag-toggle tag-toggle--neutral is-active">
          {catName(c.parent)} › {c.name}
          <button type="button" className="icon-btn" aria-label={`Remove from ${c.name}`} onClick={() => pin(c.id, false)}>
            <Icon name="x" size={11} />
          </button>
        </span>
      ))}
      {draft.in ? (
        <form onSubmit={(e) => (e.preventDefault(), create())}>
          <input className="input input--sm" autoFocus aria-label={`New topic in ${catName(draft.in)}`} placeholder={`New topic in ${catName(draft.in)}`} value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onBlur={create} onKeyDown={(e) => e.key === 'Escape' && setDraft({ in: null, name: '' })} />
        </form>
      ) : (
        <select className="input input--sm" aria-label="Add to a Knowledge topic" value="" onChange={(e) => (e.target.value.startsWith('new:') ? setDraft({ in: e.target.value.slice(4), name: '' }) : e.target.value && pin(e.target.value, true))}>
          <option value="">+ Add to topic</option>
          {cats.map((cat) => (
            <optgroup key={cat.id} label={cat.name}>
              {topics
                .filter((c) => c.parent === cat.id && !inTopic.includes(c))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              <option value={`new:${cat.id}`}>+ New topic in {cat.name}…</option>
            </optgroup>
          ))}
        </select>
      )}
    </div>
  );
}
