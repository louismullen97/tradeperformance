import { breakdown } from '../analytics/analytics';
import { getDimension } from '../analytics/dimensions';
import { edgeAnalysis, tagGaps } from '../analytics/edge';
import { commonFactors } from '../analytics/insights';
import { setupKey, strategySetups } from '../analytics/strategy';
import { TRADE_FIELDS } from '../fields/registry';
import { buildImportBatch } from '../import/importService';
import { createSuggestedConfig } from '../mapping/config';
import { schemaFingerprint } from '../source/types';
import { isTaken, tradeStatus } from '../trades/status';
import { summarise } from '../trades/summary';
import type { StandardTrade } from '../trades/types';
import { percentFromAmount, validateRecords } from '../validation/validate';
import type { SimJournal } from './strategies';

export interface Check {
  what: string;
  planted: string;
  found: string;
  pass: boolean;
}

export interface SimResult {
  name: string;
  about: string;
  records: number;
  imported: number;
  needsAttention: number;
  excluded: number;
  issues: Record<string, number>;
  mapping: Record<string, string | null>;
  taken: { count: number; winRate: number | null; netR: number; avgR: number | null };
  setups: string[];
  checks: Check[];
  trades: StandardTrade[];
}

const MIN = 10;
const fmt = (v: number | null | undefined) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`);

/** Runs a simulated journal through the real mapping, validation and import, then the analyses the pages use. */
export function runSim(j: SimJournal): SimResult {
  const schema = { datasetId: j.name, properties: j.properties, fingerprint: schemaFingerprint(j.properties) };
  const dataset = { id: j.name, kind: 'notion' as const, name: j.name, recordCount: j.records.length };
  const config = createSuggestedConfig(dataset, schema, TRADE_FIELDS);
  const nameOf = (id: string | null | undefined) => j.properties.find((p) => p.id === id)?.name ?? null;
  const report = validateRecords(j.records, j.properties, config, TRADE_FIELDS);
  // What import actually used: the suggested columns, plus any the rows corrected (a percent "P/L" read as P/L %).
  const used = percentFromAmount(config, j.properties, j.records) ?? config;
  const mapping = Object.fromEntries(Object.entries(used.entries).filter(([, e]) => e.propertyId).map(([k, e]) => [k, nameOf(e.propertyId)]));
  const trades = buildImportBatch(report, {}, dataset, config, TRADE_FIELDS).trades;
  const taken = trades.filter(isTaken);
  const s = summarise(taken);
  const checks: Check[] = [];

  for (const [field, column] of Object.entries(j.planted.mapping)) {
    checks.push({ what: `Column for ${field.replace(/_/g, ' ')}`, planted: column, found: mapping[field] ?? 'not mapped', pass: mapping[field] === column });
  }

  // Setups: merged by spelling the way the Setups page does, ranked by average R on taken trades.
  const setups = strategySetups(trades);
  const bySetup = setups
    .map((x) => ({ label: x.label, stats: summarise(taken.filter((t) => setupKey(t.setup ?? '') === x.key)) }))
    .filter((x) => x.stats.count >= MIN)
    .sort((a, b) => (b.stats.avgR ?? 0) - (a.stats.avgR ?? 0));
  const rank = (x?: { label: string; stats: { avgR: number | null; count: number } }) => (x ? `${x.label} (${fmt(x.stats.avgR)}, ${x.stats.count})` : 'none');
  if (j.planted.bestSetup) checks.push({ what: 'Best setup', planted: j.planted.bestSetup, found: rank(bySetup[0]), pass: bySetup[0]?.label === j.planted.bestSetup });
  if (j.planted.worstSetup) {
    const worst = bySetup[bySetup.length - 1];
    checks.push({ what: 'Worst setup', planted: j.planted.worstSetup, found: rank(worst), pass: worst?.label === j.planted.worstSetup });
  }

  if (j.planted.worstSession) {
    const rows = breakdown(taken, getDimension('trading_session')).filter((r) => r.stats.count >= MIN).sort((a, b) => (a.stats.avgR ?? 0) - (b.stats.avgR ?? 0));
    checks.push({ what: 'Worst session', planted: j.planted.worstSession, found: rows[0] ? `${rows[0].value} (${fmt(rows[0].stats.avgR)})` : 'no sessions', pass: rows[0]?.value === j.planted.worstSession });
  }

  // Tags: what Analyse calls your edge and what needs work, plus the "common in losses" insight.
  const edge = edgeAnalysis(taken, { limit: 20 });
  const single = (list: typeof edge.edge) => list.filter((x) => x.factors.length === 1).map((x) => x.factors[0].value);
  if (j.planted.goodTag) {
    const good = single(edge.edge);
    checks.push({ what: 'Helps: shows in "Where your edge is"', planted: j.planted.goodTag, found: good.slice(0, 4).join(', ') || 'nothing', pass: good.includes(j.planted.goodTag) });
  }
  if (j.planted.badTag) {
    const good = single(edge.edge);
    checks.push({ what: 'No mistake listed as edge', planted: `not ${j.planted.badTag}`, found: good.includes(j.planted.badTag) ? j.planted.badTag : 'not listed', pass: !good.includes(j.planted.badTag) });
    const bad = single(edge.needsWork);
    const losses = commonFactors(taken, 'loss', { limit: 8 }).map((i) => i.value);
    checks.push({ what: 'Hurts: shows in "Needs work" or common in losses', planted: j.planted.badTag, found: [...new Set([...bad.slice(0, 3), ...losses.slice(0, 3)])].join(', ') || 'nothing', pass: bad.includes(j.planted.badTag) || losses.includes(j.planted.badTag) });
  }

  if (j.planted.gapTag) {
    const mixed = trades.map((t) => ({ ...t, optional: { ...t.optional, analysed_as: ({ missed: 'Missed', backtest: 'Backtest' } as Record<string, string>)[tradeStatus(t)] ?? 'Taken' } }));
    const gaps = tagGaps(mixed).map((g) => g.tag);
    checks.push({ what: 'Gap: winning on backtests/missed, rare on taken', planted: j.planted.gapTag, found: gaps.slice(0, 3).join(', ') || 'nothing', pass: gaps.includes(j.planted.gapTag) });
  }

  return {
    name: j.name,
    about: j.about,
    records: j.records.length,
    imported: trades.length,
    needsAttention: report.counts.attention,
    excluded: report.counts.excluded,
    issues: report.issueCounts as Record<string, number>,
    mapping,
    taken: { count: s.count, winRate: s.winRate, netR: s.netR, avgR: s.avgR },
    setups: setups.map((x) => `${x.label} (${x.total})`),
    checks,
    trades,
  };
}
