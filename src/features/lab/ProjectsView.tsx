import { useMemo, useState } from 'react';
import { loadCentre } from '../../domain/centre/settings';
import { journalLink } from '../../domain/journal/journalQuery';
import { byRecent, LAB_TYPE_HINT, LAB_TYPES, LAB_VERDICTS, loadLabProjects, markLabTrades, projectStats, removeLabProject, saveLabProject, type LabProject, type LabType } from '../../domain/lab/projects';
import { plainError } from '../../domain/plainError';
import type { TradeRepository } from '../../domain/trades/repository';
import type { SourceDataset } from '../../domain/source/types';
import type { StandardTrade } from '../../domain/trades/types';
import { HttpConnector } from '../../sources/http/httpConnector';
import { createLabDatabase } from '../../sources/http/lab';
import { fmtDate, fmtR, Icon, signTone } from '../../ui/primitives';
import { setAnalyseMode } from '../performance/PerformanceTabs';
import { Ring } from './TestsView';

const BASE = '/api/notion';
const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n * 100)}%`);
const today = () => new Date().toLocaleDateString('en-CA');
/** The main journal: the first trades database that isn't a project. */
const journalId = (projects: LabProject[]) => (loadCentre().roles.trades ?? []).find((id) => !projects.some((p) => p.datasetId === id));

/** Lab → Testing: your projects (backtests, mentor recaps, challenge trades), most recent first. */
export function ProjectsView({ trades, repo, live, onTrades }: { trades: StandardTrade[]; repo: TradeRepository; live: boolean; onTrades: () => void }) {
  const [projects, setProjects] = useState(loadLabProjects);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const rows = useMemo(() => projects.map((p) => ({ p, s: projectStats(trades, p) })).sort(byRecent), [projects, trades]);
  const shown = rows.find((r) => r.p.datasetId === selected) ?? rows[0] ?? null;

  const save = (p: LabProject) => setProjects(saveLabProject(p));
  const added = async (p: LabProject) => {
    const list = saveLabProject(p);
    setProjects(list);
    setSelected(p.datasetId);
    setAdding(false);
    // Trades already synced from a linked database leave your live stats now, not at the next sync.
    const mine = trades.filter((t) => t.source.datasetId === p.datasetId);
    if (mine.length) {
      await repo.upsertMany(markLabTrades(mine, p.datasetId, list));
      onTrades();
    }
  };

  return (
    <>
      {rows.length === 0 && !adding ? (
        <div className="empty-state panel">
          <span className="empty-state__icon">
            <Icon name="target" size={20} />
          </span>
          <h2 className="section-title">Your first project</h2>
          <p className="muted">A backtest of a setup, your mentor's trade recaps, or small-risk challenge trades. Each project is its own Notion database, and its trades stay out of your live stats.</p>
          <button className="btn btn--primary" onClick={() => setAdding(true)} disabled={!live}>
            + New project
          </button>
          {!live && <p className="small muted">Connect Notion to start a project.</p>}
        </div>
      ) : (
        <div className="lab-grid">
          <section className="panel lab-list" aria-label="Projects">
            <button className="btn btn--primary btn--sm" onClick={() => setAdding(true)} disabled={!live}>
              + New project
            </button>
            {rows.map(({ p, s }) => (
              <button key={p.datasetId} className={`lab-item test-item ${shown?.p.datasetId === p.datasetId ? 'is-active' : ''}`} onClick={() => setSelected(p.datasetId)} aria-current={shown?.p.datasetId === p.datasetId}>
                <Ring value={Math.min(1, s.summary.count / Math.max(1, p.goal))} label={`${s.summary.count} of ${p.goal} trades`} />
                <span className="test-item__text">
                  <span className="strong">{p.name}</span>
                  <span className="small muted">
                    {p.type} · {p.verdict === 'Testing' ? `${s.summary.count}/${p.goal}` : p.verdict}
                    {s.summary.avgR !== null && (
                      <>
                        {' · '}
                        <span className={`strong ${signTone(s.summary.avgR)}`}>{fmtR(s.summary.avgR)}</span> avg
                      </>
                    )}
                  </span>
                </span>
              </button>
            ))}
          </section>
          {adding ? (
            <NewProject projects={projects} onCancel={() => setAdding(false)} onAdded={added} />
          ) : (
            shown && <ProjectDetail key={shown.p.datasetId} p={shown.p} s={shown.s} onSave={save} onRemove={() => (setProjects(removeLabProject(shown.p.datasetId)), setSelected(null))} />
          )}
        </div>
      )}
    </>
  );
}

function ProjectDetail({ p, s, onSave, onRemove }: { p: LabProject; s: ReturnType<typeof projectStats>; onSave: (p: LabProject) => void; onRemove: () => void }) {
  const n = s.summary.count;
  return (
    <article className="panel lesson" aria-live="polite">
      <header className="lesson__head">
        <div className="lesson__titles">
          <span className="small muted">
            {p.type} · {LAB_TYPE_HINT[p.type]}
            {s.last && ` · last trade ${fmtDate(s.last)}`}
          </span>
          <h2 className="lesson__title">{p.name}</h2>
        </div>
        <div className="lesson__r">
          <span className="lesson__r-n">
            {n}
            <span className="muted">/{p.goal}</span>
          </span>
          <span className="small muted">trades</span>
        </div>
      </header>
      <div className="test-bar" role="progressbar" aria-valuemin={0} aria-valuemax={p.goal} aria-valuenow={n} aria-label="Trades logged">
        <span style={{ width: `${Math.min(1, n / Math.max(1, p.goal)) * 100}%` }} />
      </div>
      <div className="lesson__groups">
        <div className="lesson__group">
          <span className="small muted">Win rate</span>
          <span className="strong">{pct(s.summary.winRate)}</span>
        </div>
        <div className="lesson__group">
          <span className="small muted">Avg R</span>
          <span className={`strong ${signTone(s.summary.avgR ?? 0)}`}>{s.summary.avgR === null ? '—' : fmtR(s.summary.avgR)}</span>
        </div>
        <div className="lesson__group">
          <span className="small muted">Net R</span>
          <span className={`strong ${signTone(s.summary.netR)}`}>{n ? fmtR(s.summary.netR) : '—'}</span>
        </div>
      </div>
      {n < 10 && n > 0 && <p className="small muted">Fewer than 10 trades: too early to read much into these.</p>}
      <div className="lesson__prompt">
        <div className="segmented" role="radiogroup" aria-label="Verdict">
          {LAB_VERDICTS.map((v) => (
            <button key={v} role="radio" aria-checked={p.verdict === v} className={p.verdict === v ? 'is-active' : ''} onClick={() => onSave({ ...p, verdict: v })}>
              {v}
            </button>
          ))}
        </div>
        <label className="small muted">
          Goal{' '}
          <input className="input input--sm" type="number" min={1} max={999} style={{ width: '5em' }} value={p.goal} onChange={(e) => onSave({ ...p, goal: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })} />{' '}
          trades
        </label>
      </div>
      <p className="small">
        <a className="link" href={journalLink({ dataset: p.datasetId }, '#/performance')} onClick={() => setAnalyseMode(['backtest'])}>
          Analyse these trades
        </a>
        {' · '}
        <a className="link" href={journalLink({ dataset: p.datasetId })}>
          See them in the Journal
        </a>
        {' · '}
        <button
          className="link"
          onClick={() => {
            if (confirm(`Stop tracking "${p.name}" as a project? Its Notion database is kept; its trades count as live again after the next sync.`)) onRemove();
          }}
        >
          Remove project
        </button>
      </p>
    </article>
  );
}

function NewProject({ projects, onCancel, onAdded }: { projects: LabProject[]; onCancel: () => void; onAdded: (p: LabProject) => Promise<void> }) {
  const [name, setName] = useState('');
  const [type, setType] = useState<LabType>('Backtest');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<SourceDataset[] | null>(null);
  const journal = journalId(projects);
  const project = (datasetId: string, n: string): LabProject => ({ datasetId, name: n, type, goal: type === 'Backtest' ? 30 : 20, verdict: 'Testing', created: today() });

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
      const { dataSourceId } = await createLabDatabase(BASE, { journalDataSourceId: journal, name: name.trim(), type });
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
      <div className="segmented" role="radiogroup" aria-label="Type">
        {LAB_TYPES.map((t) => (
          <button key={t} role="radio" aria-checked={type === t} className={type === t ? 'is-active' : ''} onClick={() => setType(t)} disabled={busy}>
            {t}
          </button>
        ))}
      </div>
      <p className="small muted">{LAB_TYPE_HINT[type]}</p>
      <form
        className="lesson__prompt"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void create();
        }}
      >
        <input className="input" aria-label="Project name" placeholder={type === 'Backtest' ? 'e.g. 3 Touch backtest' : type === 'Trade recap' ? 'e.g. Mentor recaps' : 'e.g. Falcon challenge'} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} disabled={busy} autoFocus />
        <button className="btn btn--primary btn--sm" type="submit" disabled={busy || !name.trim()}>
          {busy ? 'Creating…' : 'Create in Notion'}
        </button>
      </form>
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
          <h3 className="lesson__sub">Use a database you already have, as a {type.toLowerCase()}</h3>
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
