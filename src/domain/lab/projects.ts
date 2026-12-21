import { breakdown } from '../analytics/analytics';
import { mirrored } from '../sync/mirror';
import { analysedTagGroups } from '../tags/tags';
import { summarise, type TradeSummary } from '../trades/summary';
import type { StandardTrade } from '../trades/types';

/**
 * Lab projects: anything you test away from your live journal (a backtest, mentor recaps,
 * challenge trades), named by you. Each is its own Notion database of trades; Tradelens keeps
 * their trades out of your live stats (stamped as backtests, with the project as their Source)
 * and shows them in the Lab and in Analyse → Lab.
 */
export const LAB_VERDICTS = ['Testing', 'Adopt', 'Drop'] as const;
export type LabVerdict = (typeof LAB_VERDICTS)[number];

export interface LabProject {
  datasetId: string;
  name: string;
  /** Starting balance the test is run on (its P/L % turns into money from it). */
  balance?: number;
  /** What the project is, in a line. */
  note?: string;
  verdict: LabVerdict;
  created: string;
  /** Finished with: hidden from Testing and Log to, its tests still kept out of live stats. */
  archived?: boolean;
}

const KEY = 'tradelens.labProjects.v1';

export function loadLabProjects(storage: Storage | undefined = globalThis.localStorage): LabProject[] {
  if (!storage) return []; // server and tests
  try {
    const list = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveLabProject(p: LabProject, storage: Storage = localStorage): LabProject[] {
  const list = [...loadLabProjects(storage).filter((x) => x.datasetId !== p.datasetId), p];
  storage.setItem(KEY, JSON.stringify(list));
  mirrored(KEY, storage);
  return list;
}

export function removeLabProject(datasetId: string, storage: Storage = localStorage): LabProject[] {
  const list = loadLabProjects(storage).filter((x) => x.datasetId !== datasetId);
  storage.setItem(KEY, JSON.stringify(list));
  mirrored(KEY, storage);
  return list;
}

/** A project's own Performance and Journal pages: the Analyse overview and the Journal, showing only its trades. */
export interface ProjectScope {
  datasetId: string;
  performance: string;
  journal: string;
}
export const projectScope = (datasetId: string): ProjectScope => {
  const base = `#/lab/project/${encodeURIComponent(datasetId)}`;
  return { datasetId, performance: base, journal: `${base}/journal` };
};

export const labProjectFor = (datasetId: string, projects = loadLabProjects()) => projects.find((p) => p.datasetId === datasetId) ?? null;

/** A project's trades never count as live: stamp them as backtests, with the project as their Source. */
export function markLabTrades<T extends StandardTrade>(trades: T[], datasetId: string, projects = loadLabProjects()): T[] {
  const p = labProjectFor(datasetId, projects);
  if (!p) return trades;
  return trades.map((t) =>
    t.optional.trade_status === 'open' ? t : { ...t, optional: { ...t.optional, trade_status: 'backtest', trade_source: t.optional.trade_source || p.name } },
  );
}

/** Open trades that are yours to manage live: a project's copy of a trade isn't a second live trade. */
export const liveOpen = <T extends StandardTrade>(open: T[], projects = loadLabProjects()) => open.filter((t) => !labProjectFor(t.source.datasetId, projects));

/** A trade's open copies in Lab projects ("Also a test in…"): same pair, same day. */
export const projectCopies = <T extends StandardTrade>(t: T, open: T[], projects = loadLabProjects()) =>
  t.source.datasetId && labProjectFor(t.source.datasetId, projects)
    ? []
    : open.filter((c) => c.id !== t.id && labProjectFor(c.source.datasetId, projects) && c.currency_pair === t.currency_pair && c.trade_date.slice(0, 10) === t.trade_date.slice(0, 10));

/** Balance after the project's trades: simple, each trade's P/L % of the starting balance. */
export const projectBalance = (p: LabProject, netPl: number) => (p.balance ? Math.round(p.balance * (1 + netPl / 100) * 100) / 100 : null);

export interface ProjectStats {
  summary: TradeSummary;
  last: string | null;
}

export function projectStats(trades: StandardTrade[], p: LabProject): ProjectStats {
  const mine = trades.filter((t) => t.source.datasetId === p.datasetId && t.optional.trade_status !== 'open');
  return { summary: summarise(mine), last: mine.reduce<string | null>((a, t) => (!a || t.trade_date > a ? t.trade_date : a), null) };
}

/** Most recently traded first; new empty projects by when they were made. */
export const byRecent = (a: { p: LabProject; s: ProjectStats }, b: { p: LabProject; s: ProjectStats }) =>
  (b.s.last ?? b.p.created).localeCompare(a.s.last ?? a.p.created);

/** Tests needed before the strongest sub-tag in a category is worth naming. */
export const FINDING_AT = 3;

/** A project's case for a rule: its overall numbers, its most common setup, and the best sub-tag in each category. */
export function projectFindings(trades: StandardTrade[], p: LabProject): { setup: string | null; lines: string[] } {
  const mine = trades.filter((t) => t.source.datasetId === p.datasetId && t.optional.trade_status !== 'open');
  const s = summarise(mine);
  const r = (n: number | null) => (n === null ? '—' : `${n >= 0 ? '+' : ''}${n.toFixed(2)}R`);
  const setups = breakdown(mine, { key: 'setup', label: 'Setup', values: (t) => (t.setup ? [t.setup] : []) });
  const lines = [`${s.count} tests · ${s.winRate === null ? '—' : Math.round(s.winRate * 100) + '%'} win rate · ${r(s.avgR)} avg · ${r(s.netR)} net`];
  for (const g of analysedTagGroups(mine).filter((x) => x.kind === 'custom')) {
    const best = breakdown(mine, g)
      .filter((row) => row.stats.count >= FINDING_AT && row.stats.avgR !== null)
      .sort((a, b) => b.stats.avgR! - a.stats.avgR!)[0];
    if (best) lines.push(`Best ${g.label}: ${best.value} (${r(best.stats.avgR)} avg over ${best.stats.count} tests)`);
  }
  return { setup: setups[0]?.value ?? null, lines };
}
