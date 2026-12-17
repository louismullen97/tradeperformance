import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { isType, pageTypes, rowToLesson, searchPages, textDoc, type PageRow } from '../../domain/pages/pages';
import type { PageStore, PageSync } from '../../sources/http/pages';
import { LazyPageEditor } from '../../ui/LazyPageEditor';
import { PageWindow } from '../../ui/PageWindow';
import { PageClips } from '../clips/ClipsView';
import { fmtDate, Icon } from '../../ui/primitives';
import { cleanTitle, saveLesson } from './saveLesson';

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

/**
 * "+ Lesson" while writing a page: paste the point, and it's saved as a Knowledge note linked to this page
 * (and so its date), without leaving the page. The page's lessons show as chips.
 */
function PageLessons({ store, page, onOpen, ensure }: { store: PageStore; page: { id: string; type: string | null; title: string }; onOpen?: (lessonId: string) => void; ensure: () => void }) {
  const { pages: rows } = usePages(store, 'lesson');
  const mine = rows.map(rowToLesson).filter((l) => l.pageId === page.id);
  const [form, setForm] = useState<{ title: string; notes: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const save = () => {
    if (!form || !cleanTitle(form.title)) return;
    ensure();
    const from = [page.type, page.title].filter(Boolean).join(': ') || null;
    saveLesson({ title: cleanTitle(form.title), stage: 'Note', setup: null, rule: null, from, link: null, notes: form.notes.trim() || null, doc: textDoc(form.notes), pageId: page.id }, null, { pages: store });
    setSaved(cleanTitle(form.title));
    setForm(null);
  };
  return (
    <div className="page-lessons">
      <div className="page-lessons__row">
        {mine.map((l) =>
          onOpen ? (
            <button key={l.id} type="button" className="lesson-chip__tag page-lessons__chip" onClick={() => onOpen(l.id)} title="Open in Knowledge">
              <Icon name="book" size={12} /> {l.title}
            </button>
          ) : (
            <span key={l.id} className="lesson-chip__tag page-lessons__chip">
              <Icon name="book" size={12} /> {l.title}
            </span>
          ),
        )}
        {!form && (
          <button type="button" className="btn btn--sm" onClick={() => (setForm({ title: '', notes: '' }), setSaved(null))}>
            + Lesson
          </button>
        )}
        {saved && !form && (
          <span className="small muted" role="status">
            Saved “{saved}” to Knowledge.
          </span>
        )}
      </div>
      {form && (
        <form
          className="page-lessons__form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input className="input input--sm" aria-label="Lesson" placeholder="The lesson in a few words" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={120} autoFocus />
          <textarea className="input page-lessons__notes" rows={3} aria-label="Detail" placeholder="Paste the detail: what was said, the example, the numbers" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          <div className="page-lessons__foot">
            <span className="small muted">Saved as a note in Knowledge, linked to this page.</span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary btn--sm" disabled={!cleanTitle(form.title)}>
              Save lesson
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/** The page itself: type, date, title and the free-flowing body. Used in the window and the popped-out tab. */
export function PageSheet({ store, start, types, remote, onLesson }: { store: PageStore; start: Omit<PageRow, 'version' | 'updated_at'>; types: string[]; remote: boolean; onLesson?: (lessonId: string) => void }) {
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
      <PageLessons store={store} page={page} onOpen={onLesson} ensure={() => !store.get(page.id) && save({})} />
      <PageClips pageId={page.id} ensure={() => !store.get(page.id) && save({})} />
      <LazyPageEditor doc={page.doc} remote={remote} placeholder="Write, paste photos, or type / for headings and lists" onChange={(doc, text) => save({ doc, text })} />
    </article>
  );
}

/** Opens a page in its own browser window, to keep beside a webinar or video. */
export function popOut(id: string, remote: boolean) {
  window.open(`${location.pathname}#/popout/page/${encodeURIComponent(id)}${remote ? '' : '?local=1'}`, `tradelens-page-${id}`, 'popup,width=600,height=900');
}

function PageWindowFor({ store, start, types, remote, onClose, onLesson }: { store: PageStore; start: Omit<PageRow, 'version' | 'updated_at'>; types: string[]; remote: boolean; onClose: () => void; onLesson?: (lessonId: string) => void }) {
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
        <PageSheet store={store} start={saved ?? start} types={types} remote={remote} onLesson={onLesson && ((id) => (onClose(), onLesson(id)))} />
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
export function PagesView({ store, remote, newAt, openId, onLesson }: {
  store: PageStore;
  remote: boolean;
  /** Changes when "+ New page" is pressed. */
  newAt: number;
  /** A page to open, e.g. from a lesson's "From" link. */
  openId?: string | null;
  onLesson?: (lessonId: string) => void;
}) {
  const { pages } = usePages(store, 'page');
  const [type, setType] = useState<string | null>(() => new URLSearchParams(location.hash.split('?')[1] ?? '').get('type'));
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Omit<PageRow, 'version' | 'updated_at'> | null>(null);
  const types = useMemo(() => pageTypes(pages), [pages]);
  useEffect(() => void store.pull(), [store]);
  useEffect(() => {
    if (newAt) setOpen(blankPage(type));
  }, [newAt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const p = openId ? store.get(openId) : undefined;
    if (p) setOpen(p);
  }, [openId, store]);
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
      {open && <PageWindowFor key={open.id} store={store} start={open} types={types.map((t) => t.name).filter((n) => n !== 'Other')} remote={remote} onClose={() => setOpen(null)} onLesson={onLesson} />}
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
