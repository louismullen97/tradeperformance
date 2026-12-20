import { useEffect, useMemo, useState } from 'react';
import { RULE_MIN, ruleSample, topicTrades, tradeTagNames, type Source, type Stat } from '../../domain/lessons/topicTrades';
import type { StandardTrade } from '../../domain/trades/types';
import { tradeStatus } from '../../domain/trades/status';
import { knowledgeTopics } from '../../domain/pages/pages';
import type { PageStore } from '../../sources/http/pages';
import { PageWindow } from '../../ui/PageWindow';
import { fmtDate, fmtR, fmtWinRate, Icon, signTone } from '../../ui/primitives';
import { TagSearch } from '../../ui/TagSearch';
import { TradeWindow } from '../journal/TradeWindow';
import { useParked } from '../review/QuarterGaps';

const LINKS_ID = 'topics:links';
const tkey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
type Link = { tags: string[]; pinned: string[] };
const SOURCE_LABEL: Record<Source, string> = { taken: 'Taken', missed: 'Missed', backtest: 'Backtest' };
const line = (s: Stat) => (s.n ? `${s.n} trade${s.n === 1 ? '' : 's'} · ${fmtWinRate(s.winRate)} win · ${fmtR(s.avgR)}` : 'none');

/** Which trade tags each Knowledge topic stands for, and its pinned example trades. Synced like pages. */
function useTopicLink(store: PageStore, topic: string) {
  const [, bump] = useState(0);
  useEffect(() => store.subscribe(() => bump((n) => n + 1)), [store]);
  const all = () => (store.get(LINKS_ID)?.props.links as Record<string, Link> | undefined) ?? {};
  const link = all()[tkey(topic)] ?? { tags: [], pinned: [] };
  const set = (patch: Partial<Link>) => store.save({ id: LINKS_ID, kind: 'body', title: '', type: 'topic-links', day: new Date().toISOString().slice(0, 10), doc: [], text: '', props: { links: { ...all(), [tkey(topic)]: { ...link, ...patch } } } });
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
export function TopicWindow({ store, topic, trades, items, live, onClose }: { store: PageStore; topic: string; trades: StandardTrade[]; items: TopicItem[]; live: boolean; onClose: () => void }) {
  const { link, set } = useTopicLink(store, topic);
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

/** Journal: put this trade into Knowledge topics (it shows in each topic's trades, pinned), whether or not it has the topic's tags. */
export function TradeTopics({ store, tradeId }: { store: PageStore; tradeId: string }) {
  const [, bump] = useState(0);
  useEffect(() => store.subscribe(() => bump((n) => n + 1)), [store]);
  const links = (store.get(LINKS_ID)?.props.links as Record<string, Link> | undefined) ?? {};
  const names = (store.get('topics:names')?.props.names as string[] | undefined) ?? [];
  const options = [...new Set([...names, ...knowledgeTopics(store.list('page'), []).topics])];
  const nameOf = (k: string) => options.find((o) => tkey(o) === k) ?? k;
  const value = Object.entries(links).filter(([, l]) => l.pinned?.includes(tradeId)).map(([k]) => nameOf(k));
  const day = new Date().toISOString().slice(0, 10);
  const change = (next: string[]) => {
    const want = new Set(next.map(tkey));
    const out = { ...links };
    for (const k of new Set([...Object.keys(out), ...want])) {
      const l = out[k] ?? { tags: [], pinned: [] };
      const pinned = want.has(k) ? [...new Set([...(l.pinned ?? []), tradeId])] : (l.pinned ?? []).filter((x) => x !== tradeId);
      out[k] = { ...l, pinned };
    }
    store.save({ id: LINKS_ID, kind: 'body', title: '', type: 'topic-links', day, doc: [], text: '', props: { links: out } });
    // A brand-new topic gets a name so it shows in Knowledge.
    const fresh = next.filter((t) => !names.some((n) => tkey(n) === tkey(t)));
    if (fresh.length) store.save({ id: 'topics:names', kind: 'body', title: '', type: 'topic-names', day, doc: [], text: '', props: { ...store.get('topics:names')?.props, names: [...names, ...fresh] } });
  };
  return <TagSearch label="Knowledge topics" options={options} recent={[]} value={value} onChange={change} />;
}
