import { useEffect, useMemo, useState } from 'react';
import { LAB_VERDICTS, loadLabProjects, projectScope, projectStats, removeLabProject, saveLabProject, type LabProject } from '../../domain/lab/projects';
import type { Moment } from '../../domain/moments/moments';
import type { DataSourceConnector } from '../../domain/source/types';
import type { TradeRepository } from '../../domain/trades/repository';
import { tradeStatus } from '../../domain/trades/status';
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
  const [all, setAll] = useState<StandardTrade[]>([]);
  useEffect(() => void repo.list().then(setAll), [repo]);
  const scope = useMemo(() => projectScope(datasetId), [datasetId]);
  const perf = useMemo(() => performanceView(repo, datasetId), [repo, datasetId]);
  const back = '#/lab?tab=tests';

  if (!p)
    return (
      <div className="page">
        <PageHeader title="Project not found" description="It may have been removed on another device." />
        <a className="link" href={back}>
          Back to Testing
        </a>
      </div>
    );
  const s = projectStats(all, p);
  const n = s.summary.count;
  const save = (next: LabProject) => (saveLabProject(next), setP(next));

  return (
    <div className="page">
      <a className="link small" href={back}>
        ← Testing
      </a>
      <PageHeader
        title={p.name}
        description={
          <>
            {n}/{p.goal} trades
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
          onLog && (
            <button className="btn btn--primary btn--sm" onClick={() => onLog({ lab_project: datasetId })}>
              Log trade
            </button>
          )
        }
        tabs={[
          { key: 'performance', label: 'Performance', href: scope.performance },
          { key: 'journal', label: 'Journal', href: scope.journal },
        ]}
        activeTab={tab}
      />
      <div className="project-bar">
        <div className="test-bar" role="progressbar" aria-valuemin={0} aria-valuemax={p.goal} aria-valuenow={n} aria-label="Trades logged">
          <span style={{ width: `${Math.min(1, n / Math.max(1, p.goal)) * 100}%` }} />
        </div>
        <div className="segmented" role="radiogroup" aria-label="Verdict">
          {LAB_VERDICTS.map((v) => (
            <button key={v} role="radio" aria-checked={p.verdict === v} className={p.verdict === v ? 'is-active' : ''} onClick={() => save({ ...p, verdict: v })}>
              {v}
            </button>
          ))}
        </div>
        <label className="small muted">
          Goal{' '}
          <input className="input input--sm" type="number" min={1} max={999} style={{ width: '5em' }} value={p.goal} onChange={(e) => save({ ...p, goal: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })} />
        </label>
        <button
          className="link small"
          onClick={() => {
            if (confirm(`Stop tracking "${p.name}" as a project? Its Notion database is kept; its trades count as live again after the next sync.`)) {
              removeLabProject(p.datasetId);
              location.hash = back;
            }
          }}
        >
          Remove project
        </button>
      </div>
      {tab === 'journal' ? (
        <JournalPage key={datasetId} trades={repo} sync={sync} connector={connector} live={live} moments={moments} scope={scope} />
      ) : (
        <PerformanceOverview key={datasetId} trades={perf} scope={scope} />
      )}
    </div>
  );
}
