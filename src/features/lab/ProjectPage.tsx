import { useEffect, useMemo, useState } from 'react';
import { LAB_VERDICTS, loadLabProjects, projectBalance, projectScope, projectStats, removeLabProject, saveLabProject, type LabProject } from '../../domain/lab/projects';
import { Icon } from '../../ui/primitives';
import type { Moment } from '../../domain/moments/moments';
import type { DataSourceConnector } from '../../domain/source/types';
import type { TradeRepository } from '../../domain/trades/repository';
import { tradeStatus } from '../../domain/trades/status';
import { setExcluded } from '../../domain/centre/settings';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import type { TradeSync } from '../../domain/trades/writeback';
import type { LocalStorageRows } from '../../domain/centre/playbook';
import { PageHeader } from '../../ui/PageHeader';
import { fmtR, signTone } from '../../ui/primitives';
import { JournalPage } from '../journal/JournalPage';
import { PerformanceOverview } from '../performance/PerformanceOverview';

/** A project's trades for the Analyse overview, read like taken trades (read-only: never written back). */
function performanceView(repo: TradeRepository, datasetId: string): TradeRepository {
  const list = async () =>
    (await repo.list()).filter((t) => t.source.datasetId === datasetId && tradeStatus(t) !== 'open').map((t) => ({ ...t, optional: { ...t.optional, trade_status: null } }));
  return { list, count: async () => (await list()).length, upsertMany: (t) => repo.upsertMany(t), removeDataset: (id) => repo.removeDataset(id), remove: (id) => repo.remove(id) };
}

/** Lab → a project: its Performance (the Analyse overview) and its Journal, only its trades. */
export function ProjectPage({ datasetId, tab, trades: repo, sync, connector, live, moments, onLog }: {
  datasetId: string;
  tab: 'performance' | 'journal';
  trades: TradeRepository;
  sync: TradeSync;
  connector: DataSourceConnector;
  live: boolean;
  moments?: { repo: LocalStorageRows<Moment>; open: (m: Moment) => void };
  onLog?: (prefill: Record<string, TradeFieldValue>) => void;
}) {
  const [p, setP] = useState<LabProject | null>(() => loadLabProjects().find((x) => x.datasetId === datasetId) ?? null);
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  useEffect(() => void repo.list().then(setAll), [repo]);
  const scope = useMemo(() => projectScope(datasetId), [datasetId]);
  const perf = useMemo(() => performanceView(repo, datasetId), [repo, datasetId]);
  const back = '#/lab';
  const [settings, setSettings] = useState(false);

  if (!p)
    return (
      <div className="page">
        <PageHeader title="Project not found" description="It may have been removed on another device." />
        <a className="link" href={back}>
          Back to Testing
        </a>
      </div>
    );
  const s = projectStats(all ?? [], p);
  const n = s.summary.count;
  const save = (next: LabProject) => (saveLabProject(next), setP(next));
  const money = (v: number) => v.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const now = projectBalance(p, s.summary.netPl);
  const log = onLog && (() => onLog({ lab_project: datasetId }));
  // Text fields save when you leave them, not on every key (each save syncs to your other devices).
  const field = (key: 'name' | 'note' | 'balance', label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label className="field">
      <span className="label">{label}</span>
      <input
        className="input input--sm"
        defaultValue={String(p[key] ?? '')}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (key === 'name') return v && v !== p.name && save({ ...p, name: v });
          if (key === 'note') return save({ ...p, note: v || undefined });
          save({ ...p, balance: Number(v) > 0 ? Number(v) : undefined });
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        {...props}
      />
    </label>
  );

  return (
    <div className="page">
      <a className="link small" href={back}>
        ← Testing
      </a>
      <PageHeader
        title={p.name}
        description={
          <>
            {p.note && (
              <>
                {p.note}
                <br />
              </>
            )}
            {p.verdict !== 'Testing' && <strong>{p.verdict === 'Adopt' ? 'Adopted' : 'Dropped'} · </strong>}
            {p.archived && <strong>Archived · </strong>}
            {now !== null && (
              <>
                <span className={signTone(now - p.balance!)}>{money(now)}</span> from {money(p.balance!)} ·{' '}
              </>
            )}
            {n} test{n === 1 ? '' : 's'}
            {s.summary.avgR !== null && (
              <>
                {' · '}
                <span className={signTone(s.summary.avgR)}>{fmtR(s.summary.avgR)}</span> avg
              </>
            )}{' '}
            · kept out of your live stats
          </>
        }
        actions={
          <>
            <button className="btn btn--ghost btn--sm" aria-expanded={settings} onClick={() => setSettings((x) => !x)}>
              <Icon name="settings" size={14} /> Project
            </button>
            {log && (
              <button className="btn btn--primary btn--sm" onClick={log}>
                Log test
              </button>
            )}
          </>
        }
        tabs={[
          { key: 'performance', label: 'Performance', href: scope.performance },
          { key: 'journal', label: 'Journal', href: scope.journal },
        ]}
        activeTab={tab}
      />
      {settings && (
        <section className="panel project-settings" aria-label="Project settings">
          <div className="project-settings__grid">
            {field('name', 'Name', { maxLength: 60 })}
            {field('note', 'What it is', { maxLength: 140, placeholder: 'e.g. daily swings on majors' })}
            {field('balance', 'Starting balance', { type: 'number', min: 0, step: 1000, placeholder: 'e.g. 100000' })}
          </div>
          <div className="project-settings__row">
            <span className="label">Verdict</span>
            <div className="segmented" role="radiogroup" aria-label="Verdict">
              {LAB_VERDICTS.map((v) => (
                <button key={v} role="radio" aria-checked={p.verdict === v} className={p.verdict === v ? 'is-active' : ''} onClick={() => save({ ...p, verdict: v })}>
                  {v}
                </button>
              ))}
            </div>
            <span style={{ marginLeft: 'auto' }} />
            {n === 0 ? (
              <button
                className="btn btn--ghost btn--sm"
                onClick={() => {
                  // Nothing logged yet, so nothing can leak into live stats: safe to remove outright.
                  if (confirm(`Remove "${p.name}"? Its Notion database is kept.`)) {
                    removeLabProject(p.datasetId);
                    location.hash = back;
                  }
                }}
              >
                Remove project
              </button>
            ) : (
              <>
                <button className="btn btn--ghost btn--sm" onClick={() => save({ ...p, archived: !p.archived })}>
                  {p.archived ? 'Unarchive' : 'Archive'}
                </button>
                {p.archived && (
                  <button
                    className="btn btn--ghost btn--sm num-loss"
                    onClick={async () => {
                      if (!confirm(`Delete "${p.name}" and its ${n} test${n === 1 ? '' : 's'} from Tradelens for good? Its Notion database is kept, and syncs will skip it.`)) return;
                      // Skipped by syncs first, so its tests can't come back in as live trades.
                      setExcluded(p.datasetId, true);
                      await repo.removeDataset(p.datasetId);
                      removeLabProject(p.datasetId);
                      location.hash = back;
                    }}
                  >
                    Delete for good
                  </button>
                )}
              </>
            )}
          </div>
          {n > 0 && <p className="small muted">Archiving hides the project from Testing and Log test. Its tests stay out of your live stats. Once archived, you can delete it for good.</p>}
        </section>
      )}
      {p.verdict === 'Adopt' && n > 0 && (
        <div className="notice project-adopt">
          <span>Adopted. Turn what worked into a rule in your Trading plan.</span>
          <a className="btn btn--primary btn--sm" href={`#/lab?tab=knowledge&rule=${encodeURIComponent(datasetId)}`}>
            Write the rule
          </a>
        </div>
      )}
      {all === null ? null : n === 0 ? (
        <div className="empty-state panel">
          <span className="empty-state__icon">
            <Icon name="target" size={20} />
          </span>
          <h2 className="section-title">Log your first test</h2>
          <p className="muted">Each test keeps its conditions (session, timeframe, entry) and your own tag categories, so you can see which ones work as the tests add up.</p>
          {log && (
            <button className="btn btn--primary" onClick={log}>
              Log test
            </button>
          )}
        </div>
      ) : tab === 'journal' ? (
        <JournalPage key={datasetId} trades={repo} sync={sync} connector={connector} live={live} moments={moments} scope={scope} />
      ) : (
        <PerformanceOverview key={datasetId} trades={perf} scope={scope} />
      )}
    </div>
  );
}
