import { useState } from 'react';

/** Who is signed in, their data as a file, and deleting the account (testers' accounts only). */
export function AccountCard({ email, owner }: { email: string | null; owner: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const remove = async () => {
    const res = await fetch('/api/me/delete', { method: 'POST' }).catch(() => null);
    if (!res?.ok) return setProblem("Couldn't delete the account. Try again.");
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('tradelens.') && k !== 'tradelens.theme') localStorage.removeItem(k);
    } catch {
      /* nothing kept here */
    }
    location.assign('/login');
  };
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Your account</h2>
          <p className="panel__sub">{email ? `Signed in as ${email}.` : 'Signed in with the site password.'}</p>
        </div>
      </header>
      <div className="panel__body db-card__actions">
        <a className="btn btn--ghost" href="/api/db/export" download>
          Download my data
        </a>
        {!owner && !confirm && (
          <button className="btn btn--ghost" onClick={() => setConfirm(true)}>
            Delete my account
          </button>
        )}
        {confirm && (
          <>
            <span className="muted small">This deletes your account and every trade, review and image in it. It can't be undone.</span>
            <button className="btn btn--danger" onClick={() => void remove()}>
              Delete everything
            </button>
            <button className="btn btn--ghost" onClick={() => setConfirm(false)}>
              Keep my account
            </button>
          </>
        )}
        {problem && <span className="small num--neg" role="alert">{problem}</span>}
      </div>
    </section>
  );
}
