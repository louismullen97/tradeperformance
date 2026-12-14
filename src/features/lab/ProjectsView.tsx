import { useMemo, useState } from 'react';
import { loadCentre } from '../../domain/centre/settings';
import { byRecent, loadLabProjects, markLabTrades, projectScope, projectStats, saveLabProject, type LabProject } from '../../domain/lab/projects';
import { plainError } from '../../domain/plainError';
import type { SourceDataset } from '../../domain/source/types';
import type { TradeRepository } from '../../domain/trades/repository';
import type { StandardTrade } from '../../domain/trades/types';
import { HttpConnector } from '../../sources/http/httpConnector';
import { createLabDatabase } from '../../sources/http/lab';
import { fmtDate, fmtR, Icon, signTone } from '../../ui/primitives';

const BASE = '/api/notion';
const today = () => new Date().toLocaleDateString('en-CA');
/** The main journal: the first trades database that isn't a project. */
const journalId = (projects: LabProject[]) => (loadCentre().roles.trades ?? []).find((id) => !projects.some((p) => p.datasetId === id));

/** Lab → Testing: your projects, most recently traded first. Each opens its own Performance and Journal. */
export function ProjectsView({ trades, repo, live, onTrades }: { trades: StandardTrade[]; repo: TradeRepository; live: boolean; onTrades: () => void }) {
  const [projects, setProjects] = useState(loadLabProjects);
  const [adding, setAdding] = useState(false);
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
  return (
    <section className="panel lab-list" aria-label="Projects">
      <button className="btn btn--primary btn--sm" onClick={() => setAdding(true)} disabled={!live}>
        + New project
      </button>
      {rows.map(({ p, s }) => (
        <a key={p.datasetId} className="lab-item test-item" href={projectScope(p.datasetId).performance}>
          <span className="test-item__text">
            <span className="strong">{p.name}</span>
            <span className="small muted">
              {s.summary.count} trade{s.summary.count === 1 ? '' : 's'}
              {p.verdict !== 'Testing' && ` · ${p.verdict}`}
              {s.summary.avgR !== null && (
                <>
                  {' · '}
                  <span className={`strong ${signTone(s.summary.avgR)}`}>{fmtR(s.summary.avgR)}</span> avg
                </>
              )}
              {s.last && ` · last ${fmtDate(s.last)}`}
            </span>
          </span>
        </a>
      ))}
    </section>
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
      setExisting(list.filter((d) => d.id !== journal && !projects.some((p) => p.datasetId === d.id)));
    });

  return (
    <article className="panel lesson" aria-label="New project">
      <h2 className="lesson__title">New project</h2>
      <form
        className="lesson__prompt"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void create();
        }}
      >
        <input className="input" aria-label="Project name" placeholder="e.g. 3 Touch backtest" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} disabled={busy} autoFocus />
        <button className="btn btn--primary btn--sm" type="submit" disabled={busy || !name.trim()}>
          {busy ? 'Creating…' : 'Create in Notion'}
        </button>
      </form>
      <div className="lesson__prompt">
        <label className="small muted">
          Starting balance{' '}
          <input className="input input--sm" type="number" min={0} step={1000} style={{ width: '9em' }} value={balance} onChange={(e) => setBalance(e.target.value)} disabled={busy} />
        </label>
        <input className="input input--sm" aria-label="What it is (optional)" placeholder="What it is (optional), e.g. daily swings on majors" value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} disabled={busy} style={{ flex: '1 1 14rem' }} />
      </div>
      <p className="small muted">Tradelens makes a database next to your journal, with the same pairs, setups and sessions.</p>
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
