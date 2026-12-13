import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { isType, pageTypes, searchPages, type PageRow } from '../../domain/pages/pages';
import type { PageStore, PageSync } from '../../sources/http/pages';
import { LazyPageEditor } from '../../ui/LazyPageEditor';
import { PageWindow } from '../../ui/PageWindow';
import { fmtDate, Icon } from '../../ui/primitives';

const today = () => new Date().toLocaleDateString('en-CA');
const SYNC_LABEL: Record<PageSync, string> = { saved: 'Saved', saving: 'Saving…', device: 'Saved on this device', offline: 'Offline: will send when back' };

/** Re-renders whenever the store changes (here, or in a popped-out window). */
export function usePages(store: PageStore, kind: PageRow['kind']) {
  const version = useSyncExternalStore(
    (fn) => store.subscribe(fn),
    () => `${store.state}|${store.list(kind).map((p) => p.updated_at).join()}`,
  );
  return useMemo(() => ({ pages: store.list(kind), state: store.state }), [version]); // eslint-disable-line react-hooks/exhaustive-deps
}

export const blankPage = (type: string | null): Omit<PageRow, 'version' | 'updated_at'> => ({ id: crypto.randomUUID(), kind: 'page', title: '', type, day: today(), doc: [], text: '', props: {} });

/** The page itself: type, date, title and the free-flowing body. Used in the window and the popped-out tab. */
export function PageSheet({ store, start, types, remote }: { store: PageStore; start: Omit<PageRow, 'version' | 'updated_at'>; types: string[]; remote: boolean }) {
  const [page, setPage] = useState(start);
  const current = useRef(start);
  const [isNew] = useState(() => !store.get(start.id));
  const save = (patch: Partial<PageRow>) => {
    const next = { ...current.current, ...patch };
    current.current = next;
    store.save(next);
    setPage(next);
  };
  return (
    <article className="moment-page__sheet page-sheet">
      <div className="page-sheet__meta">
        <label className="page-sheet__type">
          <span className="small muted">Type</span>
          <input className="input input--sm" list="page-types" placeholder="Webinar, Trade recap…" value={page.type ?? ''} onChange={(e) => save({ type: e.target.value.slice(0, 40) || null })} maxLength={40} />
          <datalist id="page-types">
            {types.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        <label>
          <span className="small muted">Date</span>
          <input className="input input--sm" type="date" value={page.day} onChange={(e) => e.target.value && save({ day: e.target.value })} />
        </label>
      </div>
      <input className="moment-page__title lesson-title" aria-label="Title" placeholder="Untitled" value={page.title} onChange={(e) => save({ title: e.target.value.slice(0, 120) })} autoFocus={isNew} />
      <LazyPageEditor doc={page.doc} remote={remote} placeholder="Write, paste photos, or type / for headings and lists" onChange={(doc, text) => save({ doc, text })} />
    </article>
  );
}

/** Opens a page in its own browser window, to keep beside a webinar or video. */
export function popOut(id: string, remote: boolean) {
  window.open(`${location.pathname}#/popout/page/${encodeURIComponent(id)}${remote ? '' : '?local=1'}`, `tradelens-page-${id}`, 'popup,width=600,height=900');
}

function PageWindowFor({ store, start, types, remote, onClose }: { store: PageStore; start: Omit<PageRow, 'version' | 'updated_at'>; types: string[]; remote: boolean; onClose: () => void }) {
  const { state } = usePages(store, 'page');
  const saved = store.get(start.id);
  const [confirm, setConfirm] = useState(false);
  return (
    <PageWindow
      open
      title={saved?.type || start.type || 'New page'}
      status={saved ? SYNC_LABEL[state] : undefined}
      onClose={onClose}
      tools={
        <>
          <button
            type="button"
            className="btn btn--ghost btn--sm page-popout-btn"
            title="Open in its own window, to keep beside a video"
            onClick={() => {
              if (!store.get(start.id)) store.save(start);
              popOut(start.id, remote);
              onClose();
            }}
          >
            <Icon name="external" size={12} /> Pop out
          </button>
          {saved && (
            <button
              type="button"
              className={`btn btn--ghost btn--sm ${confirm ? 'num-loss' : ''}`}
              onClick={() => {
                if (!confirm) return setConfirm(true);
                store.remove(start.id);
                onClose();
              }}
            >
              {confirm ? 'Delete it? Tap again' : 'Delete'}
            </button>
          )}
        </>
      }
    >
      <div className="moment-page">
        <PageSheet store={store} start={saved ?? start} types={types} remote={remote} />
      </div>
    </PageWindow>
  );
}

function PageList({ pages, onOpen, showType }: { pages: PageRow[]; onOpen: (p: PageRow) => void; showType?: boolean }) {
  return (
    <ul className="page-list">
      {pages.map((p) => (
        <li key={p.id}>
          <button type="button" onClick={() => onOpen(p)}>
            <span className="small muted page-list__day">{fmtDate(p.day)}</span>
            <span className="page-list__text">
              <span className="strong">{p.title || (showType && p.type) || 'Untitled'}</span>
              <span className="small muted">{[showType && p.title ? p.type : null, p.text.split('\n')[0]].filter(Boolean).join(' · ') || 'Empty page'}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Lab › Pages: one panel per type (Webinar, Trade recap…), each listing its pages by date. */
export function PagesView({ store, remote, newAt }: { store: PageStore; remote: boolean; /** Changes when "+ New page" is pressed. */ newAt: number }) {
  const { pages } = usePages(store, 'page');
  const [type, setType] = useState<string | null>(() => new URLSearchParams(location.hash.split('?')[1] ?? '').get('type'));
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Omit<PageRow, 'version' | 'updated_at'> | null>(null);
  const types = useMemo(() => pageTypes(pages), [pages]);
  useEffect(() => void store.pull(), [store]);
  useEffect(() => {
    if (newAt) setOpen(blankPage(type));
  }, [newAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (t: string | null) => {
    setType(t);
    history.replaceState(null, '', t ? `#/lab?tab=pages&type=${encodeURIComponent(t)}` : '#/lab?tab=pages');
  };
  const found = q.trim() ? searchPages(pages, q) : null;
  const inType = type ? pages.filter((p) => isType(p, type)) : null;

  return (
    <>
      {pages.length === 0 ? (
        <div className="empty-state panel">
          <span className="empty-state__icon">
            <Icon name="book" size={20} />
          </span>
          <h2 className="section-title">Your first page</h2>
          <p className="muted">Notes from a webinar, your Sunday market breakdown, a coach's trade recap. Give each page a type and they collect into their own panel, newest first. Pop a page out to keep it beside the video while you write.</p>
          <button className="btn btn--primary" onClick={() => setOpen(blankPage(null))}>
            + New page
          </button>
        </div>
      ) : (
        <section className="pages">
          <div className="pages__bar">
            {type && !found && (
              <button type="button" className="link small" onClick={() => pick(null)}>
                <Icon name="arrowLeft" size={12} /> All types
              </button>
            )}
            <input className="input input--sm pages__search" type="search" aria-label="Search pages" placeholder="Search pages" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {found ? (
            found.length ? <PageList pages={found} onOpen={setOpen} showType /> : <p className="small muted">No pages match “{q.trim()}”.</p>
          ) : inType ? (
            <div className="panel pages__type">
              <h2 className="section-title">{type}</h2>
              {inType.length ? <PageList pages={inType} onOpen={setOpen} /> : <p className="small muted">No {type} pages yet.</p>}
            </div>
          ) : (
            <>
              <div className="page-types">
                {types.map((t) => (
                  <button key={t.name} type="button" className="panel page-type" onClick={() => pick(t.name)}>
                    <span className="page-type__name">{t.name}</span>
                    <span className="small muted">
                      {t.count} page{t.count === 1 ? '' : 's'} · latest {fmtDate(t.latest)}
                    </span>
                  </button>
                ))}
              </div>
              <div className="panel pages__type">
                <h2 className="section-title">Recent</h2>
                <PageList pages={pages.slice(0, 8)} onOpen={setOpen} showType />
              </div>
            </>
          )}
        </section>
      )}
      {open && <PageWindowFor key={open.id} store={store} start={open} types={types.map((t) => t.name).filter((n) => n !== 'Other')} remote={remote} onClose={() => setOpen(null)} />}
    </>
  );
}

/** #/popout/page/<id>: the page alone in its own window. */
export function PagePopout({ store, id, remote }: { store: PageStore; id: string; remote: boolean }) {
  const { pages, state } = usePages(store, 'page');
  const start = useMemo(() => store.get(id) ?? { ...blankPage(null), id }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const types = pageTypes(pages).map((t) => t.name).filter((n) => n !== 'Other');
  useEffect(() => {
    const title = () => (document.title = `${store.get(id)?.title || store.get(id)?.type || 'Page'} · Tradelens`);
    title();
    return store.subscribe(title);
  }, [store, id]);
  return (
    <div className="page-popout">
      <p className="small muted page-popout__status" aria-live="polite">
        {SYNC_LABEL[state]}
      </p>
      <div className="moment-page">
        <PageSheet store={store} start={start} types={types} remote={remote} />
      </div>
    </div>
  );
}
