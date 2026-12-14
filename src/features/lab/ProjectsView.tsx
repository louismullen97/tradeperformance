import { useMemo, useState } from 'react';
import { loadCentre } from '../../domain/centre/settings';
import { byRecent, loadLabProjects, markLabTrades, projectBalance, projectScope, projectStats, saveLabProject, type LabProject } from '../../domain/lab/projects';
import { plainError } from '../../domain/plainError';
import type { SourceDataset } from '../../domain/source/types';
import type { TradeRepository } from '../../domain/trades/repository';
import type { StandardTrade } from '../../domain/trades/types';
import { HttpConnector } from '../../sources/http/httpConnector';
import { createLabDatabase } from '../../sources/http/lab';
import { useEffect } from 'react';
import { fmtDate, fmtR, fmtWinRate, Icon, signTone } from '../../ui/primitives';

const BASE = '/api/notion';
const today = () => new Date().toLocaleDateString('en-CA');
/** The main journal: the first trades database that isn't a project. */
const journalId = (projects: LabProject[]) => (loadCentre().roles.trades ?? []).find((id) => !projects.some((p) => p.datasetId === id));

/** Lab → Testing: your projects, most recently traded first. Each opens its own Performance and Journal. */
const GROUPS = [
  { key: 'Testing', label: 'Testing' },
  { key: 'Adopt', label: 'Adopted' },
  { key: 'Drop', label: 'Dropped' },
  { key: 'archived', label: 'Archived' },
] as const;

export function ProjectsView({ trades, repo, live, onTrades, newAt = 0 }: { trades: StandardTrade[]; repo: TradeRepository; live: boolean; onTrades: () => void; /** Changes when the header's "+ New project" is pressed. */ newAt?: number }) {
  const [projects, setProjects] = useState(loadLabProjects);
  const [adding, setAdding] = useState(false);
  useEffect(() => void (newAt && live && setAdding(true)), [newAt, live]);
  const rows = useMemo(() => projects.map((p) => ({ p, s: projectStats(trades, p) })).sort(byRecent), [projects, trades]);

  const added = async (p: LabProject) => {
    const list = saveLabProject(p);
    setProjects(list);
    setAdding(false);
    // Trades already synced from a linked database leave your live stats now, not at the next sync.
    const mine = trades.filter((t) => t.source.datasetId === p.datasetId);
    if (mine.length) {
      await repo.upsertMany(markLabTrades(mine, p.datasetId, list));
      onTrades();
    }
  };

  if (adding) return <NewProject projects={projects} onCancel={() => setAdding(false)} onAdded={added} />;
  if (rows.length === 0)
    return (
      <div className="empty-state panel">
        <span className="empty-state__icon">
          <Icon name="target" size={20} />
        </span>
        <h2 className="section-title">Your first project</h2>
        <p className="muted">Anything you test away from your live journal: a backtest of a setup, a mentor's trade recaps, challenge trades. Each project is its own Notion database, kept out of your live stats and in Analyse when you pick Lab.</p>
        <button className="btn btn--primary" onClick={() => setAdding(true)} disabled={!live}>
          + New project
        </button>
        {!live && <p className="small muted">Connect Notion to start a project.</p>}
      </div>
    );
  const money = (v: number) => v.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  return (
    <div className="projects">
      {GROUPS.map((g) => {
        const list = rows.filter(({ p }) => (g.key === 'archived' ? p.archived : !p.archived && p.verdict === g.key));
        if (!list.length) return null;
        return (
          <section key={g.key} aria-label={g.label}>
            {g.key !== 'Testing' && <h2 className="section-title projects__group">{g.label}</h2>}
            <div className="projects__grid">
              {list.map(({ p, s: st }) => {
                const now = projectBalance(p, st.summary.netPl);
                return (
                  <a key={p.datasetId} className="panel project-card" href={projectScope(p.datasetId).performance}>
                    <span className="project-card__name">{p.name}</span>
                    {p.note && <span className="small muted project-card__note">{p.note}</span>}
                    {st.summary.count ? (
                      <span className="project-card__stats">
                        <span><span className="small muted">Tests</span> <strong>{st.summary.count}</strong></span>
                        <span><span className="small muted">Win rate</span> <strong>{fmtWinRate(st.summary.winRate)}</strong></span>
                        <span><span className="small muted">Net</span> <strong className={signTone(st.summary.netR)}>{fmtR(st.summary.netR)}</strong></span>
                        {now !== null && <span><span className="small muted">Balance</span> <strong className={signTone(now - p.balance!)}>{money(now)}</strong></span>}
                      </span>
                    ) : (
                      <span className="small muted">No tests yet</span>
                    )}
                    {st.last && <span className="small muted">Last test {fmtDate(st.last)}</span>}
                  </a>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function NewProject({ projects, onCancel, onAdded }: { projects: LabProject[]; onCancel: () => void; onAdded: (p: LabProject) => Promise<void> }) {
  const [name, setName] = useState('');
  const [balance, setBalance] = useState('100000');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<SourceDataset[] | null>(null);
  const journal = journalId(projects);
  const project = (datasetId: string, n: string): LabProject => ({ datasetId, name: n, verdict: 'Testing', created: today(), ...(Number(balance) > 0 && { balance: Number(balance) }), ...(note.trim() && { note: note.trim() }) });

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(plainError(e, "Couldn't create the project."));
    } finally {
      setBusy(false);
    }
  };
  const create = () =>
    run(async () => {
      if (!journal) throw new Error('Sync your Trading Centre first, so Tradelens knows which journal to copy.');
      const { dataSourceId } = await createLabDatabase(BASE, { journalDataSourceId: journal, name: name.trim() });
      await onAdded(project(dataSourceId, name.trim()));
    });
  const browse = () =>
    run(async () => {
      const list = await new HttpConnector('notion', 'Notion', BASE).listDatasets();
      // Not your main journal or a reviews, moments… database; other trade databases (a challenge, old backtests) can be linked.
      const used = new Set([journal, ...Object.entries(loadCentre().roles).flatMap(([role, ids]) => (role === 'trades' ? [] : (ids ?? [])))]);
      setExisting(list.filter((d) => !used.has(d.id) && !projects.some((p) => p.datasetId === d.id)));
    });

  return (
    <article className="panel lesson" aria-label="New project">
      <h2 className="lesson__title">New project</h2>
      <form
        className="project-settings"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void create();
        }}
      >
        <div className="project-settings__grid">
          <label className="field">
            <span className="label">Name</span>
            <input className="input input--sm" placeholder="e.g. 3 Touch backtest" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} disabled={busy} autoFocus />
          </label>
          <label className="field">
            <span className="label">Starting balance</span>
            <input className="input input--sm" type="number" min={0} step={1000} value={balance} onChange={(e) => setBalance(e.target.value)} disabled={busy} />
          </label>
          <label className="field">
            <span className="label">What it is (optional)</span>
            <input className="input input--sm" placeholder="e.g. daily swings on majors" value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} disabled={busy} />
          </label>
        </div>
        <div className="project-settings__row">
          <button className="btn btn--primary btn--sm" type="submit" disabled={busy || !name.trim()}>
            {busy ? 'Creating…' : 'Create in Notion'}
          </button>
          <span className="small muted">A database next to your journal, with the same pairs, setups and sessions.</span>
        </div>
      </form>
      {existing === null ? (
        <p className="small">
          <button className="link" onClick={() => void browse()} disabled={busy}>
            Or use a database you already have
          </button>
          {' · '}
          <button className="link" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        </p>
      ) : (
        <div className="lesson__notes">
          <h3 className="lesson__sub">Use a database you already have</h3>
          {existing.length === 0 && <p className="small muted">No other databases are shared with Tradelens.</p>}
          {existing.map((d) => (
            <button key={d.id} className="lab-item" disabled={busy} onClick={() => void run(() => onAdded(project(d.id, d.name)))}>
              <span className="strong">
                {d.icon && !d.icon.startsWith('http') ? `${d.icon} ` : ''}
                {d.name}
              </span>
            </button>
          ))}
          <p className="small">
            <button className="link" onClick={onCancel} disabled={busy}>
              Cancel
            </button>
          </p>
        </div>
      )}
      {error && (
        <p className="small num--neg" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}
