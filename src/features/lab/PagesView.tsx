import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { pageTypes, rowToLesson, textDoc, type PageRow } from '../../domain/pages/pages';
import type { PageStore, PageSync } from '../../sources/http/pages';
import { LazyPageEditor } from '../../ui/LazyPageEditor';
import { PageWindow } from '../../ui/PageWindow';
import { PageClips } from '../clips/ClipsView';
import { Icon } from '../../ui/primitives';
import { ShareButton } from '../forecast/ForecastPanels';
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
 * "+ Lesson" while writing a page: paste the point, and it's saved as a lesson to test, linked to this page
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
    saveLesson({ title: cleanTitle(form.title), stage: 'Draft', setup: null, rule: null, from, link: null, notes: form.notes.trim() || null, doc: textDoc(form.notes), pageId: page.id }, null, { pages: store });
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
            <span className="small muted">Saved as a lesson in Knowledge, linked to this page.</span>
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

/** Publish a page to a read-only link, like a forecast; publishing again updates what visitors see. */
function PageShare({ store, id }: { store: PageStore; id: string }) {
  const [shared, setShared] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/page-share?id=${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((b: { path?: string }) => live && setShared(!!b.path), () => live && setShared(false));
    return () => {
      live = false;
    };
  }, [id]);
  const share = async (on: boolean) => {
    const p = store.get(id);
    if (on && !p) throw new Error('Write something on the page first.');
    const res = await fetch('/api/page-share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, on, ...(on && p && { page: { title: p.title, type: p.type, day: p.day, doc: p.doc } }) }) });
    const body = (await res.json().catch(() => ({}))) as { path?: string; error?: { message?: string } };
    if (!res.ok) throw new Error(body.error?.message ?? `Couldn't publish (HTTP ${res.status}).`);
    return body;
  };
  return shared === null ? null : <ShareButton share={share} published={shared} what="page (publish again to update it)" />;
}

/** Opens a page in its own browser window, to keep beside a webinar or video. */
export function popOut(id: string, remote: boolean) {
  window.open(`${location.pathname}#/popout/page/${encodeURIComponent(id)}${remote ? '' : '?local=1'}`, `tradelens-page-${id}`, 'popup,width=600,height=900');
}

export function PageWindowFor({ store, start, types, remote, onClose, onLesson }: { store: PageStore; start: Omit<PageRow, 'version' | 'updated_at'>; types: string[]; remote: boolean; onClose: () => void; onLesson?: (lessonId: string) => void }) {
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
          {saved && <PageShare store={store} id={start.id} />}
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

export function PagePopout({ store, id, remote }: { store: PageStore; id: string; remote: boolean }) {
  const { pages, state } = usePages(store, 'page');
  const start = useMemo(() => store.get(id) ?? { ...blankPage(null), id }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const types = pageTypes(pages).map((t) => t.name).filter((n) => n !== 'Other');
  useEffect(() => {
    const title = () => (document.title = `${store.get(id)?.title || store.get(id)?.type || 'Page'} · Taurus`);
    title();
    return store.subscribe(title);
  }, [store, id]);
  return (
    <div className="page-popout">
      <div className="page-popout__status">
        <span className="small muted" aria-live="polite">
          {SYNC_LABEL[state]}
        </span>
        <PageShare store={store} id={id} />
      </div>
      <div className="moment-page">
        <PageSheet store={store} start={start} types={types} remote={remote} />
      </div>
    </div>
  );
}
