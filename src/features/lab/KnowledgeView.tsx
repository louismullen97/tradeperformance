import { useEffect, useMemo, useState } from 'react';
import { fmtLength } from '../../domain/clips/clips';
import {
  addCollection,
  ARCHIVE,
  loadShelf,
  markOpened,
  moveCollection,
  moveItem,
  placeOf,
  removeCollection,
  topicHomes,
  topicKey,
  renameCollection,
  saveShelf,
  seedShelf,
  SHELF_KEY,
  withParts,
  type Shelf,
} from '../../domain/lessons/collections';
import { lessonExamples, type Lesson, type LessonStage } from '../../domain/lessons/lessons';
import { docLessons, pageTopics, pageTypes, type PageRow } from '../../domain/pages/pages';
import { DAYS, fromStored, weekNumber } from '../../domain/weekend/weekend';
import { LazyPageEditor } from '../../ui/LazyPageEditor';
import { TopicWindow } from './TopicView';

const fmtToday = () => new Date().toLocaleDateString('en-CA');
import { PageWindow } from '../../ui/PageWindow';
import type { StandardTrade } from '../../domain/trades/types';
import type { PageStore } from '../../sources/http/pages';
import { fmtDate, fmtR, Icon, signTone } from '../../ui/primitives';
import { useSortable } from '../../ui/useSortable';
import { useClips } from '../clips/ClipsProvider';
import { blankPage, PageWindowFor, usePages } from './PagesView';

/** Fired after something outside this view (a new lesson) changed the collections. */
export const SHELF_EVENT = 'tradelens:shelf';
// Same name as App's NOTION_SYNCED (importing it from the app would be circular): collections from another device arrived.
const SYNCED = 'tradelens:notion-synced';

type Filter = 'all' | 'page' | 'lesson' | 'clip';
// Pages you write, lessons inside them (/lesson), and clips.
const FILTERS: [Filter, string][] = [['all', 'All'], ['page', 'Pages'], ['lesson', 'Lessons'], ['clip', 'Clips']];
const TOPIC_CHIPS = 8;
interface Item {
  key: string;
  kind: 'page' | 'lesson' | 'clip';
  stage?: LessonStage;
  title: string;
  sub: string;
  r?: number;
  day: string;
  topics: string[];
  open: () => void;
}

interface OpenBlock {
  title: string;
  body: unknown[];
  from: string;
  page?: Omit<PageRow, 'version' | 'updated_at'>;
}

/**
 * Lab › Knowledge: collections (and their parts) holding pages, lessons and clips in your order. Drag a row by its
 * handle to reorder it, or onto a collection to move it. Deleted collections leave their items in a hidden Archive.
 */
export function KnowledgeView({ store, remote, lessons, trades, openId, onLesson }: {
  store: PageStore;
  remote: boolean;
  lessons: Lesson[];
  trades: StandardTrade[];
  /** A page to open, e.g. from a lesson's "From" link. */
  openId?: string | null;
  onLesson: (id: string) => void;
}) {
  const { pages } = usePages(store, 'page');
  const clipsApi = useClips();
  const clips = clipsApi?.clips;
  const [shelf, setShelf] = useState<Shelf>(() => loadShelf() ?? { collections: [], opened: [] });
  const [at, setAt] = useState<string>('all');
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Omit<PageRow, 'version' | 'updated_at'> | null>(null);
  const [naming, setNaming] = useState<{ kind: 'new' | 'part' | 'rename'; text: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [topic, setTopic] = useState<string | null>(null);
  const [block, setBlock] = useState<OpenBlock | null>(null);
  const [topicOpen, setTopicOpen] = useState<string | null>(null);
  const [newTopic, setNewTopic] = useState<string | null>(null);
  const types = useMemo(() => pageTypes(pages).map((t) => t.name).filter((n) => n !== 'Other'), [pages]);

  useEffect(() => {
    const reload = () => setShelf(loadShelf() ?? { collections: [], opened: [] });
    const onStorage = (e: StorageEvent) => e.key === SHELF_KEY && reload();
    addEventListener(SHELF_EVENT, reload);
    addEventListener(SYNCED, reload);
    addEventListener('storage', onStorage);
    // First visit: your page types become collections, once the pages have arrived.
    void store.pull().then(() => {
      // Offline, the pages may not have arrived yet: seed another time rather than save an empty shelf.
      if (loadShelf() || store.state === 'offline') return;
      const seeded = seedShelf(store.list('page'));
      saveShelf(seeded, undefined, false);
      setShelf(seeded);
    });
    return () => {
      removeEventListener(SHELF_EVENT, reload);
      removeEventListener(SYNCED, reload);
      removeEventListener('storage', onStorage);
    };
  }, [store]);
  useEffect(() => {
    const p = openId ? store.get(openId) : undefined;
    if (p) setOpen(p);
  }, [openId, store]);
  useEffect(() => setConfirm(false), [at]);

  const update = (next: Shelf) => {
    setShelf(next);
    saveShelf(next);
  };
  const col = (id: string) => shelf.collections.find((c) => c.id === id);
  const tops = shelf.collections.filter((c) => !c.parent && c.id !== ARCHIVE);
  const partsOf = (id: string) => shelf.collections.filter((c) => c.parent === id);

  const items = useMemo(() => {
    const opened = (key: string, fn: () => void) => () => {
      const s = loadShelf() ?? shelf;
      if (!s.opened.includes(key)) update(markOpened(s, key));
      fn();
    };
    const list: Item[] = [
      ...pages.map((p) => ({ key: `page:${p.id}`, kind: 'page' as const, title: p.title || p.type || 'Untitled', sub: [p.type, fmtDate(p.day)].filter(Boolean).join(' · '), day: p.day, topics: pageTopics(p), open: opened(`page:${p.id}`, () => setOpen(p)) })),
      // Lessons written inside pages with /lesson, and inside the weekend forecasts.
      ...pages.flatMap((p) =>
        docLessons(p.doc).map((l) => {
          const from = p.title || p.type || 'Untitled page';
          return { key: `block:${p.id}:${l.id}`, kind: 'lesson' as const, title: l.title, sub: `From ${from}`, day: p.day, topics: pageTopics(p), open: opened(`block:${p.id}:${l.id}`, () => setBlock({ title: l.title, body: l.body, from, page: p })) };
        }),
      ),
      ...store
        .all()
        .filter((r) => r.type === 'weekend' && r.id.startsWith('weekend:'))
        .flatMap((r) => {
          const w = fromStored(r.props.weekend, r.day);
          return DAYS.flatMap((d) =>
            w.sheets[d.key].flatMap((e) =>
              docLessons(e.doc).map((l) => {
                const from = `Week ${weekNumber(w.weekOf)} · ${d.label}${e.pair ? ` · ${e.pair}` : ''}`;
                return { key: `block:${r.id}:${l.id}`, kind: 'lesson' as const, title: l.title, sub: `From ${from}`, day: w.weekOf, topics: [e.pair, ...e.setup.split(', ')].filter(Boolean), open: opened(`block:${r.id}:${l.id}`, () => setBlock({ title: l.title, body: l.body, from })) };
              }),
            ),
          );
        }),
      ...lessons.map((l) => {
        const ex = lessonExamples(l.title, trades);
        const n = ex.trades.length;
        // Older notes read as pages: they're writing, not yet something you test.
        if (l.stage === 'Note') return { key: `lesson:${l.id}`, kind: 'page' as const, title: l.title, sub: l.from ?? 'Page', day: '', topics: l.setup ? [l.setup] : [], open: opened(`lesson:${l.id}`, () => onLesson(l.id)) };
        return { key: `lesson:${l.id}`, kind: 'lesson' as const, stage: l.stage, title: l.title, sub: [l.setup, n ? `${n} example${n === 1 ? '' : 's'}` : 'No examples yet'].filter(Boolean).join(' · '), r: n ? ex.r : undefined, day: '', topics: l.setup ? [l.setup] : [], open: opened(`lesson:${l.id}`, () => onLesson(l.id)) };
      }),
      ...(clips ?? []).map((c) => ({ key: `clip:${c.id}`, kind: 'clip' as const, title: c.title || 'Clip', sub: [fmtLength(c.duration), c.source.label].filter(Boolean).join(' · '), day: c.day, topics: c.tags, open: opened(`clip:${c.id}`, () => clipsApi?.open(c)) })),
    ];
    return list;
  }, [pages, lessons, clips, trades, shelf]); // eslint-disable-line react-hooks/exhaustive-deps

  const byKey = new Map(items.map((i) => [i.key, i]));
  const placed = new Set(shelf.collections.flatMap((c) => c.items));
  const inCol = (id: string) => withParts(shelf, id).flatMap((c) => col(c)?.items ?? []).flatMap((k) => byKey.get(k) ?? []);
  const unsorted = items.filter((i) => !placed.has(i.key)).sort((a, b) => b.day.localeCompare(a.day) || a.title.localeCompare(b.title));
  const scope = at === 'all' ? [...tops.flatMap((c) => inCol(c.id)), ...unsorted] : at === 'none' ? unsorted : inCol(at);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const sameTopic = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]+/g, '') === b.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const shown = scope.filter((i) => (filter === 'all' || i.kind === filter) && (!topic || i.topics.some((t) => sameTopic(t, topic))) && words.every((w) => `${i.title} ${i.sub} ${i.topics.join(' ')}`.toLowerCase().includes(w)));
  // The most used topics here, as one-tap chips; any other topic is a search away.
  const named = (store.get('topics:names')?.props.homes as Record<string, string> | undefined) ?? {};
  const homes = topicHomes(shelf, items, named);
  const expanded = col(at) && at !== ARCHIVE ? (col(at)!.parent ?? at) : null;
  const topicChips = (() => {
    const n = new Map<string, number>();
    for (const i of scope) for (const t of i.topics) {
      const k = [...n.keys()].find((x) => sameTopic(x, t)) ?? t;
      n.set(k, (n.get(k) ?? 0) + 1);
    }
    // Inside a category, only its own topics (and ones not yet in any).
    const mine = (t: string) => !expanded || (homes.get(topicKey(t)) ?? expanded) === expanded;
    const top = [...n].filter(([t]) => mine(t)).sort((a, b) => b[1] - a[1]).slice(0, TOPIC_CHIPS).map(([t]) => t);
    // Topics linked to trade tags stay in view even before anything is filed under them.
    const linked = Object.keys((store.get('topics:links')?.props.links as Record<string, unknown> | undefined) ?? {});
    const names = (store.get('topics:names')?.props.names as string[] | undefined) ?? [];
    return [...top, ...names.filter((t) => mine(t) && linked.includes(t.toLowerCase().replace(/[^a-z0-9]+/g, '')) && !top.some((x) => sameTopic(x, t)))];
  })();
  const current = col(at);
  const archived = inCol(ARCHIVE).length;
  const count = (id: string) => (id === 'all' ? items.length - archived : id === 'none' ? unsorted.length : inCol(id).length);
  const nameOf = (id: string | null) => (id ? (col(id)?.name ?? 'Unsorted') : 'Unsorted');
  const parts = current && !current.parent ? partsOf(current.id) : [];

  const reorder = (id: string, before: string | null) => update(moveCollection(shelf, id, before));
  const topSort = useSortable(tops.map((c) => c.id), { onMove: reorder });
  const partSort = useSortable(expanded ? partsOf(expanded).map((c) => c.id) : [], { onMove: reorder });
  const shownKeys = shown.map((i) => i.key);
  const itemSort = useSortable(shownKeys, {
    // Reordering only means something inside a collection; All and Unsorted are sorted for you.
    onMove: current
      ? (id, before) => {
          const last = shownKeys.filter((k) => k !== id).at(-1);
          update(moveItem(shelf, id, (before ? placeOf(shelf, before) : last && placeOf(shelf, last)) ?? current.id, before ?? undefined));
        }
      : undefined,
    onDrop: (id, to) => update(moveItem(shelf, id, to === 'none' ? null : to)),
  });

  const name = (text: string) => text.trim().slice(0, 60);
  const submitName = () => {
    if (!naming || !name(naming.text)) return setNaming(null);
    if (naming.kind === 'rename' && current) update(renameCollection(shelf, current.id, name(naming.text)));
    else {
      const made = addCollection(shelf, name(naming.text), naming.kind === 'part' ? current?.id : undefined);
      update(made.shelf);
      setAt(made.id);
    }
    setNaming(null);
  };
  const newPage = () => {
    const page = blankPage(null);
    // Filed straight away; an unsaved page leaves only an id that matches nothing.
    if (current) update(moveItem(shelf, `page:${page.id}`, current.id));
    setOpen(page);
  };
  const grip = (label: string, props: object) => (
    <button type="button" className="knowledge-grip" aria-label={`Drag to reorder ${label}`} title="Drag to reorder" {...props}>
      <Icon name="grip" size={12} />
    </button>
  );
  /** A sidebar row; `sort` gives it a handle to reorder it among its siblings (`own` = the row itself moves, not a wrapper). */
  const treeRow = (id: string, label: string, sort?: ReturnType<typeof useSortable>, own = true) => (
    <div key={id} className="knowledge-tree__row" data-sort={sort && own ? id : undefined} style={own ? sort?.style(id) : undefined}>
      {sort && grip(label, sort.handle(id))}
      <button
        type="button"
        className={`knowledge-tree__btn ${at === id ? 'is-active' : ''} ${itemSort.over === id ? 'is-over' : ''}`}
        data-drop={id === 'all' || id === ARCHIVE ? undefined : id}
        onClick={() => setAt(id)}
      >
        <span className="knowledge-tree__name">{label}</span>
        <span className="small muted">{count(id)}</span>
      </button>
    </div>
  );

  return (
    <div className="knowledge">
      <nav className="panel knowledge-tree" aria-label="Collections">
        {treeRow('all', 'All')}
        <div ref={(el) => void (topSort.box.current = el)}>
          {tops.map((c) => (
            <div key={c.id} data-sort={c.id} style={topSort.style(c.id)} className="knowledge-tree__group">
              {treeRow(c.id, c.name, topSort, false)}
              {expanded === c.id && partsOf(c.id).length > 0 && (
                <div className="knowledge-tree__parts" ref={(el) => void (partSort.box.current = el)}>
                  {partsOf(c.id).map((p) => treeRow(p.id, p.name, partSort))}
                </div>
              )}
            </div>
          ))}
        </div>
        {treeRow('none', 'Unsorted')}
        {archived > 0 && <div className="knowledge-tree__archive">{treeRow(ARCHIVE, 'Archive')}</div>}
        {naming?.kind === 'new' ? (
          <form onSubmit={(e) => (e.preventDefault(), submitName())}>
            <input className="input input--sm" autoFocus aria-label="Collection name" placeholder="e.g. Psychology" value={naming.text} maxLength={60} onChange={(e) => setNaming({ ...naming, text: e.target.value })} onBlur={submitName} />
          </form>
        ) : (
          <button type="button" className="link small knowledge-tree__add" onClick={() => setNaming({ kind: 'new', text: '' })}>
            + Collection
          </button>
        )}
      </nav>

      <section className="panel knowledge-main">
        <header className="knowledge-main__head">
          <div>
            {current?.parent && (
              <button type="button" className="link small" onClick={() => setAt(current.parent!)}>
                {nameOf(current.parent)}
              </button>
            )}
            {naming?.kind === 'rename' ? (
              <form onSubmit={(e) => (e.preventDefault(), submitName())}>
                <input className="input" autoFocus aria-label="Collection name" value={naming.text} maxLength={60} onChange={(e) => setNaming({ ...naming, text: e.target.value })} onBlur={submitName} />
              </form>
            ) : (
              <h2 className="section-title">{at === 'all' ? 'Everything' : at === 'none' ? 'Unsorted' : current?.name}</h2>
            )}
            <p className="section-sub">
              {at === 'all' ? 'Pages, lessons and clips from every collection. Drag a collection by its handle to reorder it.' : at === 'none' ? 'New pages and clips wait here until you file them.' : at === ARCHIVE ? 'Kept from deleted collections. Move anything back with Move to.' : 'Drag rows by the handle into the order you want them.'}
            </p>
          </div>
          <div className="knowledge-main__actions">
            <button type="button" className="btn btn--sm btn--primary" onClick={newPage}>
              + Page
            </button>
            {clipsApi && (
              <button type="button" className="btn btn--sm" onClick={() => clipsApi.start()} disabled={clipsApi.recording}>
                <Icon name="video" size={14} /> Clip
              </button>
            )}
          </div>
        </header>
        {current && current.id !== ARCHIVE && (
          <div className="knowledge-main__manage small">
            {!current.parent && naming?.kind !== 'part' && (
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => setNaming({ kind: 'part', text: '' })}>
                + Part
              </button>
            )}
            {naming?.kind === 'part' && (
              <form onSubmit={(e) => (e.preventDefault(), submitName())}>
                <input className="input input--sm" autoFocus aria-label="Part name" placeholder="e.g. Part 1 · Market structure" value={naming.text} maxLength={60} onChange={(e) => setNaming({ ...naming, text: e.target.value })} onBlur={submitName} />
              </form>
            )}
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setNaming({ kind: 'rename', text: current.name })}>
              Rename
            </button>
            <button
              type="button"
              className={`btn btn--sm btn--ghost ${confirm ? 'num-loss' : ''}`}
              onClick={() => {
                if (!confirm) return setConfirm(true);
                update(removeCollection(shelf, current.id));
                setAt(current.parent ?? 'all');
              }}
            >
              {confirm ? `Delete ${current.parent ? 'this part' : 'it and its parts'}? Anything in it moves to the Archive. Tap again` : current.parent ? 'Delete part' : 'Delete collection'}
            </button>
          </div>
        )}
        {parts.length > 0 && (
          <div className="knowledge-parts">
            {parts.map((p) => {
              const list = inCol(p.id);
              const seen = list.filter((i) => shelf.opened.includes(i.key)).length;
              return (
                <button key={p.id} type="button" className={`knowledge-part ${itemSort.over === p.id ? 'is-over' : ''}`} data-drop={p.id} onClick={() => setAt(p.id)}>
                  <span className="strong">{p.name}</span>
                  <span className="small muted">
                    {list.length} item{list.length === 1 ? '' : 's'} · {seen} opened
                  </span>
                  <span className="knowledge-part__bar">
                    <i style={{ width: `${list.length ? (seen / list.length) * 100 : 0}%` }} />
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <div className="knowledge-main__filters">
          {FILTERS.map(([f, label]) => (
            <button key={f} type="button" className={`pill ${filter === f ? 'is-active' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {label}
            </button>
          ))}
          <input className="input input--sm knowledge-main__search" type="search" aria-label="Search knowledge" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="knowledge-topics" role="group" aria-label="Topics">
          {[...new Set([...(topic ? [topic] : []), ...topicChips])].map((t) => (
            <button key={t} type="button" className={`tag-toggle tag-toggle--neutral ${topic === t ? 'is-active' : ''}`} aria-pressed={topic === t} onClick={() => setTopic(topic === t ? null : t)}>
              {topic === t && <Icon name="check" size={11} />}
              {t}
            </button>
          ))}
          {topic && (
            <button type="button" className="btn btn--sm btn--primary" onClick={() => setTopicOpen(topic)}>
              Open “{topic}” with its trades
            </button>
          )}
          {newTopic === null ? (
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => setNewTopic('')}>
              + Topic
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const name = newTopic.trim().slice(0, 60);
                if (name) {
                  const names = (store.get('topics:names')?.props.names as string[] | undefined) ?? [];
                  // A topic made inside a category belongs to it.
                  const homesNow = { ...named, ...(expanded && !named[topicKey(name)] ? { [topicKey(name)]: expanded } : {}) };
                  if (!names.some((x) => sameTopic(x, name)) || homesNow !== named) store.save({ id: 'topics:names', kind: 'body', title: '', type: 'topic-names', day: fmtToday(), doc: [], text: '', props: { names: names.some((x) => sameTopic(x, name)) ? names : [...names, name], homes: homesNow } });
                  setTopic(name);
                  setTopicOpen(name);
                }
                setNewTopic(null);
              }}
            >
              <input className="input input--sm" autoFocus aria-label="New topic" placeholder="e.g. Management · Low Tests" value={newTopic} onChange={(e) => setNewTopic(e.target.value)} onBlur={() => !newTopic.trim() && setNewTopic(null)} />
            </form>
          )}
        </div>
        {shown.length ? (
          <ul className="knowledge-items" ref={(el) => void (itemSort.box.current = el)}>
            {shown.map((i) => {
              const place = placeOf(shelf, i.key);
              return (
                <li key={i.key} className="knowledge-item" data-sort={i.key} style={itemSort.style(i.key)}>
                  {grip(i.title, itemSort.handle(i.key))}
                  <span className="knowledge-item__icon" aria-hidden>
                    <Icon name={i.kind === 'page' ? 'file' : i.kind === 'clip' ? 'video' : 'book'} size={14} />
                  </span>
                  <button type="button" className="knowledge-item__main" onClick={i.open}>
                    <span className="strong">
                      {i.title}
                      {i.stage && <span className="tag knowledge-item__stage">{i.stage}</span>}
                    </span>
                    <span className="small muted">
                      {i.sub}
                      {(at === 'all' || (current && !current.parent)) && ` · ${nameOf(place)}`}
                      {i.r !== undefined && <span className={`strong ${signTone(i.r)}`}> · {fmtR(i.r)}</span>}
                    </span>
                  </button>
                  <span className="select select--sm knowledge-item__move">
                    <select aria-label={`Move ${i.title} to`} value={place ?? ''} onChange={(e) => update(moveItem(shelf, i.key, e.target.value || null))}>
                      <option value="">Unsorted</option>
                      {tops.flatMap((c) => [c, ...partsOf(c.id)]).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.parent ? `\u00a0\u00a0${c.name}` : c.name}
                        </option>
                      ))}
                      {col(ARCHIVE) && <option value={ARCHIVE}>Archive</option>}
                    </select>
                    <Icon name="chevronDown" size={12} className="select__chevron" />
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="muted small knowledge-main__empty">
            {scope.length ? 'Nothing matches.' : at === 'all' ? 'Write a page or clip a video to start.' : 'Nothing here yet. Drag something onto it, or add a page here.'}
          </p>
        )}
      </section>
      {topicOpen && (
        <TopicWindow
          store={store}
          topic={topicOpen}
          trades={trades}
          live={remote}
          items={items.filter((i) => i.topics.some((t) => sameTopic(t, topicOpen)))}
          onClose={() => setTopicOpen(null)}
        />
      )}
      {block && (
        <PageWindow open title="Lesson" onClose={() => setBlock(null)}>
          <article className="knowledge-lesson">
            <h2 className="knowledge-lesson__title">{block.title}</h2>
            <p className="small muted">
              From{' '}
              {block.page ? (
                <button type="button" className="link small" onClick={() => (setBlock(null), setOpen(block.page!))}>
                  {block.from}
                </button>
              ) : (
                block.from
              )}
            </p>
            {block.body.length ? <LazyPageEditor key={block.title} doc={block.body} remote={remote} editable={false} /> : <p className="small muted">Nothing nested under this lesson yet.</p>}
          </article>
        </PageWindow>
      )}
      {open && <PageWindowFor key={open.id} store={store} start={open} types={types} remote={remote} onClose={() => setOpen(null)} onLesson={onLesson} />}
    </div>
  );
}
