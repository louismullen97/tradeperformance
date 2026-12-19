import { plainError } from '../plainError';
import type { ImportResult, ImportTarget } from '../import/targets';
import type { MappingConfigRepository } from '../mapping/repository';
import type { MappingConfig } from '../mapping/types';
import { reconcileMapping } from '../mapping/reconcile';
import { evaluateMapping } from '../mapping/evaluate';
import type { DataSourceConnector, SourceDataset, SourceSchema } from '../source/types';
import { validateRecords } from '../validation/validate';
import { detectRoles, scoreRole, type CentreRole, type Detection } from './detect';
import { loadLabProjects } from '../lab/projects';
import { loadCentre, saveCentre, type CentreSettings } from './settings';

export type SyncOutcome = { status: 'synced'; result: ImportResult } | { status: 'linked' } | { status: 'off' } | { status: 'needs_mapping'; message: string } | { status: 'error'; message: string };

/** Read every shared database's schema and work out its role. */
export async function detectCentre(connector: DataSourceConnector, targets: ImportTarget[]): Promise<Detection[]> {
  const datasets = await connector.listDatasets();
  const inputs: { dataset: SourceDataset; schema: SourceSchema }[] = [];
  for (const dataset of datasets) inputs.push({ dataset, schema: await connector.getSchema(dataset.id) });
  const fields = Object.fromEntries(targets.map((t) => [t.key, t.fields])) as Parameters<typeof detectRoles>[1];
  const lab = new Set(loadLabProjects().map((p) => p.datasetId));
  // A Lab project is always a trade database, whatever its name or columns suggest.
  return detectRoles(inputs, fields).map((d) => (lab.has(d.dataset.id) && d.role !== 'trades' && fields.trades ? { ...d, role: 'trades', candidate: scoreRole('trades', fields.trades, d.dataset, d.schema) } : d));
}

/**
 * A Lab project's multi-selects are its own tag categories: never folded into the journal's tag
 * groups by a look-alike name ("HTF context" is not "Context"). Its Tags column still maps.
 */
export function ownCategories(config: MappingConfig): MappingConfig {
  const entries = Object.fromEntries(
    Object.entries(config.entries).map(([k, e]) => [k, k.endsWith('_tags') ? { ...e, propertyId: null, propertyNameSnapshot: null } : e]),
  );
  return { ...config, entries };
}

/**
 * Import every recognised database. Saved mappings (from the wizard or an
 * earlier sync) take priority over fresh suggestions, so manual fixes stick.
 */
export async function syncCentre(
  detections: Detection[],
  services: { connector: DataSourceConnector; mappings: MappingConfigRepository; targets: ImportTarget[] },
  onProgress?: (datasetId: string, outcome: SyncOutcome | 'syncing') => void,
): Promise<Record<string, SyncOutcome>> {
  const out: Record<string, SyncOutcome> = {};
  const roles: CentreSettings['roles'] = {};
  const excluded = new Set(loadCentre().excluded ?? []);
  const lab = new Set(loadLabProjects().map((p) => p.datasetId));
  for (const d of detections) {
    if (!d.role) continue;
    if (excluded.has(d.dataset.id)) {
      out[d.dataset.id] = { status: 'off' };
      onProgress?.(d.dataset.id, out[d.dataset.id]);
      continue;
    }
    roles[d.role] = [...(roles[d.role] ?? []), d.dataset.id];
    if (d.role === 'reviews') {
      out[d.dataset.id] = { status: 'linked' };
      onProgress?.(d.dataset.id, out[d.dataset.id]);
      continue;
    }
    const target = services.targets.find((t) => t.key === d.role);
    if (!target) continue;
    onProgress?.(d.dataset.id, 'syncing');
    try {
      const saved = await services.mappings.find(d.dataset.kind, d.dataset.id, d.role);
      const found = saved ? reconcileMapping(saved, d.schema, target.fields).config : d.candidate!.config!;
      const config = lab.has(d.dataset.id) ? ownCategories(found) : found;
      if (!evaluateMapping(config, d.schema.properties, target.fields).canProceed) {
        out[d.dataset.id] = { status: 'needs_mapping', message: 'Some required fields need matching — open it in the import wizard.' };
      } else {
        const records = await services.connector.fetchRecords(d.dataset.id);
        const report = validateRecords(records, d.schema.properties, config, target.fields);
        const result = await target.commit(report, {}, d.dataset, config);
        await services.mappings.save(config);
        out[d.dataset.id] = { status: 'synced', result };
      }
    } catch (e) {
      out[d.dataset.id] = { status: 'error', message: plainError(e, 'Sync failed.') };
    }
    onProgress?.(d.dataset.id, out[d.dataset.id]);
  }
  saveCentre({ ...loadCentre(), roles: roles as Partial<Record<CentreRole, string[]>>, lastSync: new Date().toISOString() });
  return out;
}

export type AutoSyncResult = 'synced' | 'recent' | 'unsent_edits' | 'nothing_found';

/**
 * Background refresh when the app opens: finds the Trading Centre's databases and syncs them,
 * so nobody has to pick or map anything. Skipped if it synced recently, or while edits made in
 * Tradelens haven't reached Notion yet (a sync would overwrite them locally).
 */
export async function autoSync(
  services: { connector: DataSourceConnector; mappings: MappingConfigRepository; targets: ImportTarget[] },
  edits: { flush(): Promise<void>; pending(): { state: string }[] },
  { now = Date.now(), lastSync = loadCentre().lastSync, minGapMs = 5 * 60_000, onProgress }: { now?: number; lastSync?: string; minGapMs?: number; onProgress?: (rows: SyncRow[]) => void } = {},
): Promise<AutoSyncResult> {
  if (lastSync && now - Date.parse(lastSync) < minGapMs) return 'recent';
  await edits.flush();
  // Conflicts wait for the user's decision and don't block a refresh.
  if (edits.pending().some((e) => e.state !== 'conflict')) return 'unsent_edits';
  const detections = await detectCentre(services.connector, services.targets);
  if (!detections.some((d) => d.role)) return 'nothing_found';
  let rows: SyncRow[] = detections.filter((d) => d.role).map((d) => ({ id: d.dataset.id, name: d.dataset.name, state: 'waiting' }));
  onProgress?.(rows);
  await syncCentre(detections, services, (id, o) => {
    rows = rows.map((r) => (r.id === id ? { ...r, ...rowState(o) } : r));
    onProgress?.(rows);
  });
  return 'synced';
}

/** One database's line in the first-run progress list. */
export interface SyncRow {
  id: string;
  name: string;
  state: 'waiting' | 'syncing' | 'done' | 'skipped' | 'error';
  count?: number;
}

const rowState = (o: SyncOutcome | 'syncing'): Pick<SyncRow, 'state' | 'count'> =>
  o === 'syncing' ? { state: 'syncing' } : o.status === 'synced' ? { state: 'done', count: o.result.imported } : o.status === 'error' || o.status === 'needs_mapping' ? { state: 'error' } : { state: 'skipped' };
