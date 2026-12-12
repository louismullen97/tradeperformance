import type { FieldDefinition } from '../fields/types';
import { filterTrades, journalLink, parseJournalQuery, type JournalQuery } from '../journal/journalQuery';
import type { SourceKind } from '../source/types';
import { summarise, type TradeSummary } from '../trades/summary';
import { tradeStatus } from '../trades/status';
import type { StandardTrade } from '../trades/types';

/**
 * Tests: a question asked of the charts ("Do 3 Touch trades in London work?"), one row each in a
 * Tests database. The question is a saved journal filter; its results are the backtests that match,
 * compared with the live trades that match. A goal (number of backtests) says when to decide.
 */
export const TEST_VERDICTS = ['Adopt', 'Keep testing', 'Drop'] as const;
export type TestVerdict = (typeof TEST_VERDICTS)[number];
export const DEFAULT_GOAL = 30;

const field = (key: string, label: string, aliases: string[], description: string, valueKind: FieldDefinition['valueKind'] = 'string'): FieldDefinition => ({
  key,
  label,
  description,
  required: false,
  valueKind,
  group: 'meta',
  aliases,
  example: '',
});

export const TEST_FIELDS: readonly FieldDefinition[] = [
  { key: 'title', label: 'Test', description: 'The question, in a few words.', required: true, valueKind: 'string', group: 'core', aliases: ['Name', 'Title', 'Test'], example: '3 Touch in London' },
  field('filter', 'Filter', ['Filter', 'Query'], 'Which trades count, as a journal filter (set by Tradelens).'),
  field('goal', 'Goal', ['Goal', 'Trades needed', 'Sample'], 'Backtests to log before deciding.', 'number'),
  field('target', 'Target R', ['Target R', 'Target', 'Target avg R'], 'The average R that would make it worth adopting.', 'number'),
  field('verdict', 'Verdict', ['Verdict', 'Decision', 'Status'], 'Adopt, Keep testing or Drop.'),
  field('notes', 'Notes', ['Notes', 'Hypothesis', 'Thoughts'], 'What you expect and why.'),
];

export interface StrategyTest {
  id: string;
  title: string;
  /** A journal query string, e.g. "setup=3%20Touch&trading_session=London". */
  filter: string;
  goal: number;
  target: number | null;
  verdict: TestVerdict | null;
  notes: string | null;
  source: { kind: SourceKind; datasetId: string; datasetName: string; recordId: string; recordUrl?: string };
}

/** Reads loose spellings ("adopted", "dropped", "running") as a verdict; anything else is still running. */
export function testVerdict(v: unknown): TestVerdict | null {
  const s = String(v ?? '').toLowerCase();
  return /adopt|pass|yes/.test(s) ? 'Adopt' : /drop|fail|no\b|reject/.test(s) ? 'Drop' : /keep|more/.test(s) ? 'Keep testing' : null;
}

export const testQuery = (filter: string): JournalQuery => parseJournalQuery(`?${filter}`);
export const filterString = (q: Partial<JournalQuery>) => journalLink({ dims: q.dims, from: q.from, to: q.to, tag: q.tag, dataset: q.dataset }, '').replace(/^\?/, '');

export interface TestResults {
  backtests: StandardTrade[];
  live: StandardTrade[];
  bt: TradeSummary;
  lv: TradeSummary;
  /** 0–1 towards the goal. */
  progress: number;
}

/** The backtests that answer a test, and the live (taken) trades that match the same filter. */
export function testResults(test: Pick<StrategyTest, 'filter' | 'goal'>, trades: StandardTrade[]): TestResults {
  const hits = filterTrades(trades, testQuery(test.filter)).sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  const backtests = hits.filter((t) => tradeStatus(t) === 'backtest');
  const live = hits.filter((t) => tradeStatus(t) === 'taken');
  return { backtests, live, bt: summarise(backtests), lv: summarise(live), progress: Math.min(1, backtests.length / Math.max(1, test.goal)) };
}

/** A database of backtests often has no Status column: its rows are all backtests. */
export function markBacktests<T extends StandardTrade>(trades: T[], datasetName: string): T[] {
  if (!/back.?test/i.test(datasetName)) return trades;
  return trades.map((t) => (t.optional.trade_status ? t : { ...t, optional: { ...t.optional, trade_status: 'backtest' } }));
}
