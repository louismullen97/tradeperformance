import { getDimension } from '../analytics/dimensions';
import type { FieldDefinition } from '../fields/types';
import type { SourceKind } from '../source/types';
import { isOpen, isTaken } from '../trades/status';
import type { StandardTrade } from '../trades/types';

/** One trading account from the Accounts database: its size and the rules it's traded under. */
export interface AccountProfile {
  id: string;
  /** Must match the Account value on trades. */
  name: string;
  type: string | null;
  startingBalance: number | null;
  /** Percentages of the starting balance (2 = 2%). */
  profitTarget: number | null;
  maxDrawdown: number | null;
  dailyLossLimit: number | null;
  /** Trades allowed per day (taken and still open). */
  maxTradesPerDay: number | null;
  /** Largest risk allowed on one trade, in % (0.5 = 0.5%). */
  maxRiskPerTrade: number | null;
  /** Sessions trades may be taken in, matched to the Session on trades. Empty = any. */
  allowedSessions: string[];
  /** "Static" counts losses from the starting balance; anything else from the highest balance reached. */
  drawdownType: string | null;
  status: string | null;
  /** Trades before this date belong to an earlier account of the same name. */
  startDate: string | null;
  /** Consistency rule: no single day may make more than this % of the total profit. */
  consistencyRule: number | null;
  /** Days with at least one trade needed before passing or a payout. */
  minTradingDays: number | null;
  /** Date the target must be reached by. */
  deadline: string | null;
  /** Any other rules, one per line, e.g. "No trading during red news". */
  otherRules: string[];
  source: { kind: SourceKind; datasetId: string; datasetName: string; recordId: string; recordUrl?: string };
}

export interface AccountRepository {
  list(): Promise<AccountProfile[]>;
  replaceDataset(datasetId: string, entries: AccountProfile[]): Promise<void>;
}

const num = (key: string, label: string, aliases: string[], unit?: FieldDefinition['unit']): FieldDefinition => ({ key, label, description: label, required: false, valueKind: 'number', group: 'meta', unit, aliases, example: '' });
const text = (key: string, label: string, aliases: string[]): FieldDefinition => ({ key, label, description: label, required: false, valueKind: 'string', group: 'meta', aliases, example: '' });

export const ACCOUNT_FIELDS: readonly FieldDefinition[] = [
  { key: 'account_name', label: 'Account', description: 'Account name — must match the Account on your trades.', required: true, valueKind: 'string', group: 'core', aliases: ['Account', 'Account Name'], example: 'FTMO 100k' },
  text('account_type', 'Type', ['Type', 'Account Type', 'Kind']),
  num('starting_balance', 'Starting balance', ['Starting balance', 'Account size', 'Size', 'Balance', 'Initial balance'], 'currency'),
  num('profit_target', 'Profit target %', ['Profit target', 'Target', 'Profit target %', 'Target %'], 'percent'),
  num('max_drawdown', 'Max drawdown %', ['Max drawdown', 'Max loss', 'Drawdown limit', 'Max drawdown %', 'Overall loss limit'], 'percent'),
  num('daily_loss_limit', 'Daily loss limit %', ['Daily loss limit', 'Daily drawdown', 'Max daily loss', 'Daily loss limit %'], 'percent'),
  num('max_trades_per_day', 'Max trades per day', ['Max trades per day', 'Max trades', 'Trades per day', 'Daily trade limit']),
  num('max_risk_per_trade', 'Max risk per trade %', ['Max risk per trade', 'Max risk', 'Risk per trade', 'Max risk per trade %', 'Max risk %'], 'percent'),
  { key: 'allowed_sessions', label: 'Allowed sessions', description: 'Sessions you may trade this account in, e.g. London, New York.', required: false, valueKind: 'string_list', group: 'meta', aliases: ['Allowed sessions', 'Sessions', 'Trading sessions'], example: 'London, New York' },
  text('drawdown_type', 'Drawdown type', ['Drawdown type', 'Drawdown', 'Drawdown rule']),
  text('account_status', 'Status', ['Status', 'State', 'Phase']),
  { key: 'start_date', label: 'Start date', description: 'When the account started.', required: false, valueKind: 'date', group: 'meta', aliases: ['Start date', 'Started', 'Date', 'Opened'], example: '' },
  num('consistency_rule', 'Consistency rule %', ['Consistency rule %', 'Consistency rule', 'Consistency', 'Consistency score', 'Max day %', 'Best day limit']),
  num('min_trading_days', 'Min trading days', ['Min trading days', 'Minimum trading days', 'Trading days', 'Min days']),
  { key: 'deadline', label: 'Deadline', description: 'Date the target must be reached by.', required: false, valueKind: 'date', group: 'meta', aliases: ['Deadline', 'End date', 'Time limit', 'Expires'], example: '' },
  text('other_rules', 'Other rules', ['Other rules', 'Rules', 'Notes', 'Extra rules']),
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const accountsOf = getDimension('account').values;

export interface AccountProgress {
  name: string;
  profile: AccountProfile | null;
  trades: number;
  /** Net P/L as % of the starting balance (simple sum, as prop firms measure it). */
  netPct: number;
  netAmount: number | null;
  /** Share of the profit target reached, 0–1+ (null without a target). */
  targetProgress: number | null;
  /** Loss counted against the max drawdown, in %. */
  drawdownPct: number;
  drawdownUsed: number | null;
  /** Today's P/L in %, and the share of the daily loss limit it has used. */
  todayPct: number;
  dailyUsed: number | null;
  /** Trades taken or opened today, and the share of the daily maximum used. */
  todayTrades: number;
  tradesUsed: number | null;
  /** Today's trades that broke the risk or session rule. */
  oversized: number;
  offSession: number;
  /** Distinct days traded, and the share of the minimum reached. */
  tradingDays: number;
  daysProgress: number | null;
  /** Best day's share of the total profit, in % (null until in profit). Over the consistency rule = not yet consistent. */
  bestDayShare: number | null;
  consistent: boolean | null;
  /** Calendar days until the deadline (negative once passed). */
  daysLeft: number | null;
}

// Percent rules over 100% can't be right: usually an amount, or a whole number typed into a Notion % column (which shows 8 as 800%).
const PERCENT_RULES = [
  ['profitTarget', 'Profit target'],
  ['maxDrawdown', 'Max drawdown'],
  ['dailyLossLimit', 'Daily loss limit'],
  ['maxRiskPerTrade', 'Max risk per trade'],
] as const;
type PercentRule = (typeof PERCENT_RULES)[number][0];
export const suspectRules = (p: AccountProfile | null) => PERCENT_RULES.filter(([k]) => (p?.[k] ?? 0) > 100).map(([key, label]) => ({ key, label, value: p![key]! }));

/** What a percent rule over 100% probably meant: the number as typed into a Notion % column, or an amount of the starting balance. */
export function percentFixes(value: number, percentColumn: boolean, balance: number | null): { kind: 'typed' | 'amount'; amount: number; value: number }[] {
  const typed = percentColumn ? Number((value / 100).toFixed(6)) : value;
  const out: { kind: 'typed' | 'amount'; amount: number; value: number }[] = [];
  if (percentColumn && typed <= 100) out.push({ kind: 'typed', amount: typed, value: typed });
  if (balance && typed <= balance) out.push({ kind: 'amount', amount: typed, value: Number(((typed / balance) * 100).toFixed(4)) });
  return out;
}

/** Progress of one account towards its target and against its loss limits. */
export function accountProgress(name: string, profile: AccountProfile | null, trades: StandardTrade[], today: string): AccountProgress {
  const bad = new Set(suspectRules(profile).map((r) => r.key));
  const rule = (k: PercentRule) => (bad.has(k) ? null : profile?.[k]);
  const mine = trades
    .filter((t) => isTaken(t) && accountsOf(t).some((a) => norm(a) === norm(name)) && (!profile?.startDate || t.trade_date >= profile.startDate))
    .sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  let net = 0;
  let peak = 0;
  for (const t of mine) {
    net += t.profit_loss_percentage;
    peak = Math.max(peak, net);
  }
  const drawdownPct = /static/i.test(profile?.drawdownType ?? '') ? Math.max(0, -net) : peak - net;
  const today_ = trades.filter((t) => (isTaken(t) || isOpen(t)) && t.trade_date === today && accountsOf(t).some((a) => norm(a) === norm(name)));
  const allowed = new Set((profile?.allowedSessions ?? []).map(norm));
  const session = (t: StandardTrade) => (typeof t.optional.trading_session === 'string' ? norm(t.optional.trading_session) : '');
  const todayPct = mine.filter((t) => t.trade_date === today).reduce((s, t) => s + t.profit_loss_percentage, 0);
  const share = (v: number, limit: number | null | undefined) => (limit ? v / limit : null);
  const byDay = new Map<string, number>();
  for (const t of mine) byDay.set(t.trade_date, (byDay.get(t.trade_date) ?? 0) + t.profit_loss_percentage);
  const bestDayShare = net > 0 ? (Math.max(...byDay.values()) / net) * 100 : null;
  return {
    name,
    profile,
    trades: mine.length,
    netPct: net,
    netAmount: profile?.startingBalance ? (profile.startingBalance * net) / 100 : null,
    targetProgress: share(net, rule('profitTarget')),
    drawdownPct,
    drawdownUsed: share(drawdownPct, rule('maxDrawdown')),
    todayPct,
    dailyUsed: share(Math.max(0, -todayPct), rule('dailyLossLimit')),
    todayTrades: today_.length,
    tradesUsed: share(today_.length, profile?.maxTradesPerDay),
    // Tiny tolerance: 0.5000001% risk from a rounded entry isn't a broken rule.
    oversized: rule('maxRiskPerTrade') ? today_.filter((t) => t.risk_percentage > rule('maxRiskPerTrade')! + 1e-6).length : 0,
    offSession: allowed.size ? today_.filter((t) => session(t) && !allowed.has(session(t))).length : 0,
    tradingDays: byDay.size,
    daysProgress: share(byDay.size, profile?.minTradingDays),
    bestDayShare,
    consistent: profile?.consistencyRule && bestDayShare !== null ? bestDayShare <= profile.consistencyRule + 1e-6 : null,
    daysLeft: profile?.deadline ? Math.round((Date.parse(profile.deadline) - Date.parse(today)) / 86_400_000) : null,
  };
}

/** Every account: those in the Accounts database plus any named on trades, active ones first. */
export function allAccounts(profiles: AccountProfile[], trades: StandardTrade[], today: string): AccountProgress[] {
  const byName = new Map<string, { name: string; profile: AccountProfile | null }>();
  for (const p of profiles) byName.set(norm(p.name), { name: p.name, profile: p });
  for (const t of trades) for (const a of accountsOf(t)) if (!byName.has(norm(a))) byName.set(norm(a), { name: a, profile: null });
  return [...byName.values()].map(({ name, profile }) => accountProgress(name, profile, trades, today)).sort((a, b) => Number(isClosed(a)) - Number(isClosed(b)) || b.trades - a.trades);
}

/** At this share of a limit Tradelens starts warning. */
export const WARN_AT = 0.75;

export interface LimitStatus {
  level: 'ok' | 'warning' | 'breached';
  /** Plain lines, e.g. "0.8% of 4% daily loss", "2 of 3 trades". */
  parts: string[];
}

const pct = (n: number) => `${Number(n.toFixed(2))}%`;

/** Today's standing against an account's rules, for the top bar and the account card. */
export function limitStatus(a: AccountProgress): LimitStatus {
  const p = a.profile;
  const parts: string[] = [];
  if (p?.dailyLossLimit && a.dailyUsed !== null) parts.push(`${pct(Math.max(0, -a.todayPct))} of ${pct(p.dailyLossLimit)} daily loss`);
  if (p?.maxTradesPerDay) parts.push(`${a.todayTrades} of ${p.maxTradesPerDay} trades`);
  if (p?.maxDrawdown && (a.drawdownUsed ?? 0) >= WARN_AT) parts.push(`${pct(a.drawdownPct)} of ${pct(p.maxDrawdown)} drawdown`);
  if (a.oversized) parts.push(`${a.oversized} over max risk`);
  if (a.offSession) parts.push(`${a.offSession} outside your sessions`);
  const used = Math.max(a.dailyUsed ?? 0, a.drawdownUsed ?? 0, a.tradesUsed ?? 0);
  const level = used >= 1 || a.oversized || a.offSession ? 'breached' : used >= WARN_AT ? 'warning' : 'ok';
  return { level, parts };
}

const isClosed = (a: AccountProgress) => /closed|failed|breach|inactive|archiv/i.test(a.profile?.status ?? '');
const hasRules = (p: AccountProfile | null) => !!(p?.dailyLossLimit || p?.maxTradesPerDay || p?.maxDrawdown || p?.maxRiskPerTrade || p?.allowedSessions?.length);

/** Active accounts with rules, the one closest to a limit first. */
export function watchedAccounts(accounts: AccountProgress[]): (AccountProgress & { status: LimitStatus })[] {
  const rank = { breached: 2, warning: 1, ok: 0 };
  const used = (a: AccountProgress) => Math.max(a.dailyUsed ?? 0, a.drawdownUsed ?? 0, a.tradesUsed ?? 0);
  return accounts
    .filter((a) => !isClosed(a) && hasRules(a.profile))
    .map((a) => ({ ...a, status: limitStatus(a) }))
    .sort((a, b) => rank[b.status.level] - rank[a.status.level] || b.todayTrades - a.todayTrades || used(b) - used(a));
}
