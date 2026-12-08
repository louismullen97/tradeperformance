import { getDimension } from '../analytics/dimensions';
import type { FieldDefinition } from '../fields/types';
import type { SourceKind } from '../source/types';
import { isTaken } from '../trades/status';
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
  /** "Static" counts losses from the starting balance; anything else from the highest balance reached. */
  drawdownType: string | null;
  status: string | null;
  /** Trades before this date belong to an earlier account of the same name. */
  startDate: string | null;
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
  text('drawdown_type', 'Drawdown type', ['Drawdown type', 'Drawdown', 'Drawdown rule']),
  text('account_status', 'Status', ['Status', 'State', 'Phase']),
  { key: 'start_date', label: 'Start date', description: 'When the account started.', required: false, valueKind: 'date', group: 'meta', aliases: ['Start date', 'Started', 'Date', 'Opened'], example: '' },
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
}

/** Progress of one account towards its target and against its loss limits. */
export function accountProgress(name: string, profile: AccountProfile | null, trades: StandardTrade[], today: string): AccountProgress {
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
  const todayPct = mine.filter((t) => t.trade_date === today).reduce((s, t) => s + t.profit_loss_percentage, 0);
  const share = (v: number, limit: number | null | undefined) => (limit ? v / limit : null);
  return {
    name,
    profile,
    trades: mine.length,
    netPct: net,
    netAmount: profile?.startingBalance ? (profile.startingBalance * net) / 100 : null,
    targetProgress: share(net, profile?.profitTarget),
    drawdownPct,
    drawdownUsed: share(drawdownPct, profile?.maxDrawdown),
    todayPct,
    dailyUsed: share(Math.max(0, -todayPct), profile?.dailyLossLimit),
  };
}

/** Every account: those in the Accounts database plus any named on trades, active ones first. */
export function allAccounts(profiles: AccountProfile[], trades: StandardTrade[], today: string): AccountProgress[] {
  const byName = new Map<string, { name: string; profile: AccountProfile | null }>();
  for (const p of profiles) byName.set(norm(p.name), { name: p.name, profile: p });
  for (const t of trades) for (const a of accountsOf(t)) if (!byName.has(norm(a))) byName.set(norm(a), { name: a, profile: null });
  const closed = (p: AccountProgress) => /closed|failed|breach|inactive|archiv/i.test(p.profile?.status ?? '');
  return [...byName.values()].map(({ name, profile }) => accountProgress(name, profile, trades, today)).sort((a, b) => Number(closed(a)) - Number(closed(b)) || b.trades - a.trades);
}
