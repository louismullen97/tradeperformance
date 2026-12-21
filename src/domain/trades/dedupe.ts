import { tradeStatus } from './status';
import type { StandardTrade } from './types';

/** Same real trade: pair (any spelling) and day. Not direction: a test database without a Direction column must still match. */
const keyOf = (t: StandardTrade) =>
  t.currency_pair && t.trade_date ? `${t.currency_pair.toUpperCase().replace(/[^A-Z0-9]/g, '')}|${t.trade_date.slice(0, 10)}` : t.id; // no pair or day: nothing to match on

/**
 * One real trade counts once. A project test that matches a taken or missed journal trade is dropped,
 * and its tags are added to the journal trade. A test that two projects both hold counts once, from the
 * first project. Matches inside one dataset are kept: two entries on one day can be a real re-entry.
 * shortcut: matches on pair + day only (a same-day test in the other direction merges too), add an explicit link if that ever matters.
 */
export function dedupeTrades(trades: StandardTrade[]): StandardTrade[] {
  const keeper = new Map<string, StandardTrade>();
  for (const t of trades) {
    const k = keyOf(t);
    const cur = keeper.get(k);
    if (!cur || (tradeStatus(cur) === 'backtest' && tradeStatus(t) !== 'backtest')) keeper.set(k, t);
  }
  const extra = new Map<string, StandardTrade[]>();
  const out: StandardTrade[] = [];
  for (const t of trades) {
    const win = keeper.get(keyOf(t))!;
    const dupe = tradeStatus(t) === 'backtest' && t.source.datasetId !== win.source.datasetId && tradeStatus(win) !== 'open';
    if (dupe) extra.set(win.id, [...(extra.get(win.id) ?? []), t]);
    else out.push(t);
  }
  return out.map((t) => (extra.has(t.id) ? withTags(t, extra.get(t.id)!) : t));
}

function withTags(t: StandardTrade, from: StandardTrade[]): StandardTrade {
  const optional = { ...t.optional };
  for (const f of from)
    for (const [k, v] of Object.entries(f.optional)) {
      const mine = optional[k];
      if (Array.isArray(v) && (Array.isArray(mine) || mine == null)) optional[k] = [...new Set([...(mine ?? []), ...v])];
    }
  return { ...t, optional };
}
