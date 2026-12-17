import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { fmtLength } from '../../domain/clips/clips';
import {
  addCollection,
  loadShelf,
  markOpened,
  moveCollection,
  moveItem,
  placeOf,
  removeCollection,
  renameCollection,
  saveShelf,
  seedShelf,
  SHELF_KEY,
  withParts,
  type Shelf,
} from '../../domain/lessons/collections';
import { lessonExamples, type Lesson, type LessonStage } from '../../domain/lessons/lessons';
import { pageTypes, type PageRow } from '../../domain/pages/pages';
import type { StandardTrade } from '../../domain/trades/types';
import type { PageStore } from '../../sources/http/pages';
import { fmtDate, fmtR, Icon, signTone } from '../../ui/primitives';
import { useClips } from '../clips/ClipsProvider';
import { blankPage, PageWindowFor, usePages } from './PagesView';

/** Fired after something outside this view (a new lesson) changed the collections. */
export const SHELF_EVENT = 'tradelens:shelf';
// Same name as App's NOTION_SYNCED (importing it from the app would be circular): collections from another device arrived.
const SYNCED = 'tradelens:notion-synced';

type Filter = 'all' | 'page' | LessonStage | 'clip';
const FILTERS: [Filter, string][] = [['all', 'All'], ['page', 'Pages'], ['Note', 'Notes'], ['Draft', 'Drafts'], ['Rule', 'Rules'], ['clip', 'Clips']];
interface Item {
  key: string;
  kind: 'page' | 'lesson' | 'clip';
  stage?: LessonStage;
  title: string;
  sub: string;
  r?: number;
  day: string;
  open: () => void;
}

/**
 * Lab › Knowledge: collections (and their parts) holding pages, lessons and clips in your order. Drag a row to
 * reorder it or onto a collection to move it; phones use Move to.
 */
export function KnowledgeView({ store, remote, lessons, trades, openId, onLesson, onNewLesson }: {
  store: PageStore;
  remote: boolean;
  lessons: Lesson[];
  trades: StandardTrade[];
  /** A page to open, e.g. from a lesson's "From" link. */
  openId?: string | null;
  onLesson: (id: string) => void;
  /** "+ New note", to be filed in this collection (null = Unsorted). */
  onNewLesson: (collection: string | null) => void;
}) {
  const { pages } = usePages(store, 'page');
  const clipsApi = useClips();
  const clips = clipsApi?.clips;
  const [shelf, setShelf] = useState<Shelf>(() => loadShelf() ?? { collections: [], opened: [] });
  const [at, setAt] = useState<string>('all');
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Omit<PageRow, 'version' | 'updated_at'> | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  // A collection being dragged in the sidebar, to reorder it among its siblings.
  const [dragCol, setDragCol] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [naming, setNaming] = useState<{ kind: 'new' | 'part' | 'rename'; text: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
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
  const tops = shelf.collections.filter((c) => !c.parent);
  const partsOf = (id: string) => shelf.collections.filter((c) => c.parent === id);

  const items = useMemo(() => {
    const opened = (key: string, fn: () => void) => () => {
      const s = loadShelf() ?? shelf;
      if (!s.opened.includes(key)) update(markOpened(s, key));
      fn();
    };
    const list: Item[] = [
      ...pages.map((p) => ({ key: `page:${p.id}`, kind: 'page' as const, title: p.title || p.type || 'Untitled', sub: [p.type, fmtDate(p.day)].filter(Boolean).join(' · '), day: p.day, open: opened(`page:${p.id}`, () => setOpen(p)) })),
      ...lessons.map((l) => {
        const ex = lessonExamples(l.title, trades);
        const n = ex.trades.length;
        return { key: `lesson:${l.id}`, kind: 'lesson' as const, stage: l.stage, title: l.title, sub: [l.setup, n ? `${n} example${n === 1 ? '' : 's'}` : l.stage === 'Note' ? l.from : 'No examples yet'].filter(Boolean).join(' · '), r: n ? ex.r : undefined, day: '', open: opened(`lesson:${l.id}`, () => onLesson(l.id)) };
      }),
      ...(clips ?? []).map((c) => ({ key: `clip:${c.id}`, kind: 'clip' as const, title: c.title || 'Clip', sub: [fmtLength(c.duration), c.source.label].filter(Boolean).join(' · '), day: c.day, open: opened(`clip:${c.id}`, () => clipsApi?.open(c)) })),
    ];
    return list;
  }, [pages, lessons, clips, trades, shelf]); // eslint-disable-line react-hooks/exhaustive-deps

  const byKey = new Map(items.map((i) => [i.key, i]));
  const placed = new Set(shelf.collections.flatMap((c) => c.items));
  const inCol = (id: string) => withParts(shelf, id).flatMap((c) => col(c)?.items ?? []).flatMap((k) => byKey.get(k) ?? []);
  const unsorted = items.filter((i) => !placed.has(i.key)).sort((a, b) => b.day.localeCompare(a.day) || a.title.localeCompare(b.title));
  const scope = at === 'all' ? [...tops.flatMap((c) => inCol(c.id)), ...unsorted] : at === 'none' ? unsorted : inCol(at);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = scope.filter((i) => (filter === 'all' || i.kind === filter || i.stage === filter) && words.every((w) => `${i.title} ${i.sub}`.toLowerCase().includes(w)));
  const current = col(at);
  const count = (id: string) => (id === 'all' ? items.length : id === 'none' ? unsorted.length : inCol(id).length);
  const nameOf = (id: string | null) => (id ? (col(id)?.name ?? 'Unsorted') : 'Unsorted');

  const drop = (to: string | null, before?: string) => {
    if (drag) update(moveItem(shelf, drag, to, before));
    setDrag(null);
    setOver(null);
  };
  const target = (id: string, to: string | null, before?: string) => ({
    onDragOver: (e: DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      setOver(id);
    },
    onDragLeave: () => setOver((o) => (o === id ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      drop(to, before);
    },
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
  const sibling = (id: string) => !!dragCol && dragCol !== id && col(dragCol)?.parent === col(id)?.parent;
  const colDrag = (id: string) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', id);
      setDragCol(id);
    },
    onDragEnd: () => (setDragCol(null), setOver(null)),
  });
  const treeBtn = (id: string, label: string) => (
    <button
      key={id}
      type="button"
      className={`knowledge-tree__btn ${at === id ? 'is-active' : ''} ${over === `t:${id}` ? 'is-over' : ''} ${dragCol === id ? 'is-dragging' : ''}`}
      onClick={() => setAt(id)}
      {...(col(id) ? colDrag(id) : {})}
      {...(dragCol
        ? sibling(id)
          ? {
              onDragOver: (e: DragEvent) => (e.preventDefault(), setOver(`t:${id}`)),
              onDragLeave: () => setOver((o) => (o === `t:${id}` ? null : o)),
              onDrop: (e: DragEvent) => (e.preventDefault(), update(moveCollection(shelf, dragCol, id)), setDragCol(null), setOver(null)),
            }
          : {}
        : id !== 'all'
          ? target(`t:${id}`, id === 'none' ? null : id)
          : {})}
    >
      <span className="knowledge-tree__name">{label}</span>
      <span className="small muted">{count(id)}</span>
    </button>
  );
  const parts = current && !current.parent ? partsOf(current.id) : [];

  return (
    <div className="knowledge">
      <nav className="panel knowledge-tree" aria-label="Collections">
        {treeBtn('all', 'All')}
        {tops.map((c) => (
          <div key={c.id}>
            {treeBtn(c.id, c.name)}
            {(at === c.id || current?.parent === c.id) && partsOf(c.id).length > 0 && <div className="knowledge-tree__parts">{partsOf(c.id).map((p) => treeBtn(p.id, p.name))}</div>}
          </div>
        ))}
        {treeBtn('none', 'Unsorted')}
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
              {at === 'all' ? 'Pages, lessons and clips from every collection. Drag collections in the list to reorder them.' : at === 'none' ? 'New clips and notes wait here until you file them.' : 'Drag rows into the order you want them.'}
            </p>
          </div>
          <div className="knowledge-main__actions">
            <button type="button" className="btn btn--sm btn--primary" onClick={newPage}>
              + Page
            </button>
            <button type="button" className="btn btn--sm" onClick={() => onNewLesson(current?.id ?? null)}>
              + Note
            </button>
            {clipsApi && (
              <button type="button" className="btn btn--sm" onClick={() => clipsApi.start()} disabled={clipsApi.recording}>
                <Icon name="video" size={14} /> Clip
              </button>
            )}
          </div>
        </header>
        {current && (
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
              {confirm ? `Delete ${current.parent ? 'this part' : 'it and its parts'}? Items move to Unsorted. Tap again` : current.parent ? 'Delete part' : 'Delete collection'}
            </button>
          </div>
        )}
        {parts.length > 0 && (
          <div className="knowledge-parts">
            {parts.map((p) => {
              const list = inCol(p.id);
              const seen = list.filter((i) => shelf.opened.includes(i.key)).length;
              return (
                <button key={p.id} type="button" className={`knowledge-part ${over === `p:${p.id}` ? 'is-over' : ''}`} onClick={() => setAt(p.id)} {...target(`p:${p.id}`, p.id)}>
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
        {shown.length ? (
          <ul className="knowledge-items">
            {shown.map((i) => {
              const place = placeOf(shelf, i.key);
              return (
                <li
                  key={i.key}
                  className={`knowledge-item ${drag === i.key ? 'is-dragging' : ''} ${over === `i:${i.key}` ? 'is-over' : ''}`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', i.key);
                    setDrag(i.key);
                  }}
                  onDragEnd={() => (setDrag(null), setOver(null))}
                  {...(drag !== i.key ? target(`i:${i.key}`, place, i.key) : {})}
                >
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
                    </select>
                    <Icon name="chevronDown" size={12} className="select__chevron" />
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="muted small knowledge-main__empty">
            {scope.length ? 'Nothing matches.' : at === 'all' ? 'Write a page, a note or clip a video to start.' : 'Nothing here yet. Drag something in, or add a page here.'}
          </p>
        )}
      </section>
      {open && <PageWindowFor key={open.id} store={store} start={open} types={types} remote={remote} onClose={() => setOpen(null)} onLesson={onLesson} />}
    </div>
  );
}
