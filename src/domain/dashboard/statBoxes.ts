import { mirrored } from '../sync/mirror';
import type { PerformanceStats } from '../analytics/analytics';

/** A data box the user can put in the Dashboard's top row. */
export interface StatBox {
  key: string;
  label: string;
  /** Formatted figure, its tone (sign) and the small line underneath. */
  show: (p: PerformanceStats) => { value: string; tone?: 'positive' | 'negative'; foot: string };
}

const num = (n: number | null, dp = 2) => (n === null ? '—' : n.toFixed(dp));
const minus = (s: string) => s.replace('-', '−');
const signed = (n: number | null, unit: string, dp = 2) => (n === null ? '—' : minus(`${n > 0 ? '+' : ''}${n.toFixed(dp)}${unit}`));
const tone = (n: number | null) => (n === null || n === 0 ? undefined : n > 0 ? 'positive' : 'negative');
const money = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

/** Wins ÷ losses by count. Null with no losses. */
export const winLossRatio = (p: PerformanceStats) => (p.losses ? p.wins / p.losses : null);
/** Average win ÷ size of the average loss, in R. Null without both. */
export const payoffRatio = (p: PerformanceStats) => (p.avgWinR !== null && p.avgLossR ? p.avgWinR / Math.abs(p.avgLossR) : null);

export const STAT_BOXES: StatBox[] = [
  { key: 'net_r', label: 'Net R', show: (p) => ({ value: signed(p.netR, 'R'), tone: tone(p.netR), foot: `${p.count} trades · ${p.tradingDays} days` }) },
  { key: 'net_pct', label: 'Net P/L %', show: (p) => ({ value: signed(p.netPl, '%'), tone: tone(p.netPl), foot: 'Sum of trade P/L %' }) },
  {
    key: 'net_amount',
    label: 'Net P/L amount',
    show: (p) => ({
      value: p.netAmount === null ? '—' : minus(`${p.netAmount > 0 ? '+' : ''}${money.format(p.netAmount)}`),
      tone: tone(p.netAmount),
      foot: p.netAmount === null ? 'No P/L amounts in your journal' : 'Sum of trade P/L amounts',
    }),
  },
  { key: 'win_rate', label: 'Win rate', show: (p) => ({ value: p.winRate === null ? '—' : `${Math.round(p.winRate * 100)}%`, foot: `${p.wins}W · ${p.losses}L · ${p.breakeven} BE` }) },
  { key: 'win_loss', label: 'Win/loss ratio', show: (p) => ({ value: num(winLossRatio(p)), foot: `${p.wins} wins ÷ ${p.losses} losses` }) },
  { key: 'payoff', label: 'Avg win ÷ avg loss', show: (p) => ({ value: num(payoffRatio(p)), foot: 'Average win vs average loss, in R' }) },
  { key: 'profit_factor', label: 'Profit factor', show: (p) => ({ value: num(p.profitFactor), foot: 'R won ÷ R lost' }) },
  { key: 'expectancy', label: 'Expectancy', show: (p) => ({ value: signed(p.avgR, 'R'), tone: tone(p.avgR), foot: 'Average R per trade' }) },
  { key: 'avg_win', label: 'Average win', show: (p) => ({ value: signed(p.avgWinR, 'R'), tone: tone(p.avgWinR), foot: `Over ${p.wins} winning trades` }) },
  { key: 'avg_loss', label: 'Average loss', show: (p) => ({ value: signed(p.avgLossR, 'R'), tone: tone(p.avgLossR), foot: `Over ${p.losses} losing trades` }) },
  { key: 'best_trade', label: 'Best trade', show: (p) => ({ value: signed(p.bestTradeR, 'R'), tone: tone(p.bestTradeR), foot: 'Largest single result' }) },
  { key: 'worst_trade', label: 'Worst trade', show: (p) => ({ value: signed(p.worstTradeR, 'R'), tone: tone(p.worstTradeR), foot: 'Lowest single result' }) },
  {
    key: 'max_drawdown',
    label: 'Max drawdown',
    show: (p) => ({
      value: p.maxDrawdownR ? `−${p.maxDrawdownR.toFixed(2)}R` : '0R',
      tone: p.maxDrawdownR ? 'negative' : undefined,
      foot: p.currentDrawdownR ? `Currently −${p.currentDrawdownR.toFixed(2)}R from peak` : 'At equity high',
    }),
  },
  { key: 'streaks', label: 'Streaks', show: (p) => ({ value: `${p.longestWinStreak}W / ${p.longestLossStreak}L`, foot: 'Longest win / loss run' }) },
  { key: 'trades', label: 'Trades', show: (p) => ({ value: String(p.count), foot: `On ${p.tradingDays} trading days` }) },
  { key: 'avg_risk', label: 'Average risk', show: (p) => ({ value: p.avgRisk === null ? '—' : `${num(p.avgRisk)}%`, foot: 'Risk per trade' }) },
];

export const DEFAULT_BOXES = ['net_r', 'win_rate', 'profit_factor', 'expectancy', 'max_drawdown', 'streaks'];

const KEY = 'tradelens.dashboard.v1';

/** The saved box keys, in order. Unknown or repeated keys are dropped; anything unreadable gives the default. */
export function loadBoxes(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): string[] {
  try {
    const saved: unknown = JSON.parse(storage?.getItem(KEY) ?? 'null')?.boxes;
    if (!Array.isArray(saved)) return DEFAULT_BOXES;
    return [...new Set(saved)].filter((k): k is string => STAT_BOXES.some((b) => b.key === k));
  } catch {
    return DEFAULT_BOXES;
  }
}

export function saveBoxes(boxes: string[], storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(KEY, JSON.stringify({ boxes }));
    mirrored(KEY, storage);
  } catch {
    // Private mode or full storage: the choice just won't persist.
  }
}
