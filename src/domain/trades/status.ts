import type { StandardTrade } from './types';

/**
 * Taken, missed and backtested trades can all live in the same source
 * database. Missed trades record what the trade *would* have done; backtests
 * are setups studied on historical charts or observed without risk. Only
 * taken trades count towards the journal, P/L, performance and reviews.
 * Missed trades are analysed on the Missed Trades page; every status feeds
 * the Strategy page, where each source is kept apart.
 */
export type TradeStatus = 'taken' | 'missed' | 'backtest';

export function tradeStatus(t: StandardTrade): TradeStatus {
  const s = t.optional.trade_status;
  return s === 'missed' || s === 'backtest' ? s : 'taken';
}

export const isTaken = (t: StandardTrade) => tradeStatus(t) === 'taken';
export const isMissed = (t: StandardTrade) => tradeStatus(t) === 'missed';
export const isBacktest = (t: StandardTrade) => tradeStatus(t) === 'backtest';

export const takenOnly = (trades: StandardTrade[]) => trades.filter(isTaken);
export const missedOnly = (trades: StandardTrade[]) => trades.filter(isMissed);
export const backtestOnly = (trades: StandardTrade[]) => trades.filter(isBacktest);
