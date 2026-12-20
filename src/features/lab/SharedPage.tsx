import { useEffect, useState } from 'react';
import { LazyPageEditor } from '../../ui/LazyPageEditor';

interface Loaded {
  title: string;
  type: string | null;
  day: string;
  doc: unknown[];
}
const longDate = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

/** A published Lab page at /p/<token>: read-only, no sign-in. */
export function SharedPage({ token }: { token: string }) {
  const [page, setPage] = useState<Loaded | 'gone' | null>(null);
  useEffect(() => {
    fetch(`/api/shared/page/${token}`)
      .then((r) => (r.ok ? r.json() : 'gone'))
      .then(setPage, () => setPage('gone'));
  }, [token]);
  useEffect(() => {
    if (page && page !== 'gone') document.title = `${page.title || page.type || 'Page'} · Taurus`;
  }, [page]);

  if (!page) return <main className="shared-fc"><p className="muted">Loading page…</p></main>;
  if (page === 'gone')
    return (
      <main className="shared-fc">
        <h1 className="shared-fc__title">This page isn't published</h1>
        <p className="muted">The link may be mistyped, or its owner has unpublished it.</p>
      </main>
    );
  return (
    <main className="shared-fc shared-page">
      <header className="shared-fc__head">
        <span className="shared-fc__brand">Taurus</span>
        <h1 className="shared-fc__title">{page.title || 'Untitled'}</h1>
        <p className="shared-fc__date">{[page.type, longDate(page.day)].filter(Boolean).join(' · ')}</p>
      </header>
      <LazyPageEditor doc={page.doc} remote={false} editable={false} />
      <footer className="shared-fc__foot muted small">Shared from Taurus · read-only</footer>
    </main>
  );
}
