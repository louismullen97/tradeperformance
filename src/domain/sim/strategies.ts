import type { SourceProperty, SourceRecord, SourceValue } from '../source/types';

/**
 * Simulated journals for different trading styles, each with its own column names and quirks, and with patterns
 * planted on purpose so we can check Tradelens finds them. Deterministic: the same seed gives the same journal.
 */
export interface Planted {
  /** Setup with the best / worst average R among taken trades. */
  bestSetup?: string;
  worstSetup?: string;
  /** A tag that clearly helps / hurts. */
  goodTag?: string;
  badTag?: string;
  /** Session (or killzone) that loses. */
  worstSession?: string;
  /** A tag common on winning missed / backtest trades but rare on taken ones. */
  gapTag?: string;
  /** Which column should feed which Tradelens field. */
  mapping: Record<string, string>;
}

export interface SimJournal {
  name: string;
  about: string;
  properties: SourceProperty[];
  records: SourceRecord[];
  planted: Planted;
}

/** Small seeded random generator (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    pick: <T,>(list: readonly T[]) => list[Math.floor(next() * list.length)],
    chance: (p: number) => next() < p,
    between: (lo: number, hi: number) => lo + next() * (hi - lo),
  };
}
type Rng = ReturnType<typeof rng>;

const P = (id: string, name: string, type: SourceProperty['type']): SourceProperty => ({ id, name, type, nativeType: type });
const date = (d: string): SourceValue => ({ kind: 'date', start: d, end: null });
const sel = (name: string | null): SourceValue => (name ? { kind: 'select', name } : { kind: 'empty' });
const multi = (names: string[]): SourceValue => ({ kind: 'multi_select', names });
const num = (n: number | null): SourceValue => (n === null ? { kind: 'empty' } : { kind: 'number', number: Math.round(n * 100) / 100 });
const text = (t: string): SourceValue => (t ? { kind: 'text', text: t } : { kind: 'empty' });

/** Trading days (Mon–Fri) from a start date. */
function* weekdays(start: string): Generator<string> {
  const d = new Date(`${start}T00:00:00Z`);
  for (;;) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) yield d.toISOString().slice(0, 10);
    d.setUTCDate(d.getUTCDate() + 1);
  }
}

/** A win pays `reward` (with some spread); a loss is a full -1R, sometimes a partial. */
function outcome(r: Rng, winChance: number, reward: number): number {
  if (r.chance(Math.min(0.95, Math.max(0.05, winChance)))) return Math.max(0.2, reward + r.between(-0.4, 0.4) * reward);
  return r.chance(0.15) ? -r.between(0.3, 0.8) : -1;
}

/** 1. London scalper: lots of small trades, a "Mistakes" column, sessions. */
function scalper(): SimJournal {
  const r = rng(1);
  const properties = [
    P('d', 'Date', 'date'), P('sym', 'Symbol', 'select'), P('strat', 'Strategy', 'select'), P('risk', 'Risk %', 'number'), P('rr', 'R', 'number'),
    P('pl', 'P&L %', 'number'), P('dir', 'Direction', 'select'), P('sess', 'Session', 'select'), P('mist', 'Mistakes', 'multi_select'), P('tags', 'Tags', 'multi_select'),
  ];
  const setups = { ORB: 0.58, Pullback: 0.52, Fade: 0.4 } as const;
  const sessions = { London: 0.05, 'New York': 0, Asian: -0.14 } as const;
  const records: SourceRecord[] = [];
  const days = weekdays('2025-01-06');
  for (let day = 0; day < 240; day++) {
    const d = days.next().value!;
    const n = 3 + Math.floor(r.next() * 5);
    for (let k = 0; k < n; k++) {
      const setup = r.pick(Object.keys(setups)) as keyof typeof setups;
      const session = r.chance(0.15) ? 'Asian' : r.chance(0.55) ? 'London' : 'New York';
      const over = k >= 5 && r.chance(0.8); // trade 6+ of the day
      const aPlus = r.chance(0.25);
      const mistakes = [...(over ? ['Overtrading'] : []), ...(r.chance(0.1) ? ['Moved stop'] : [])];
      const win = setups[setup] + sessions[session] + (over ? -0.22 : 0) + (aPlus ? 0.12 : 0);
      const rr = outcome(r, win, 1.2);
      const risk = 0.5;
      records.push({
        id: `scalp-${records.length}`,
        values: { d: date(d), sym: sel(r.pick(['EURUSD', 'GBPUSD', 'EURGBP'])), strat: sel(setup), risk: num(risk), rr: num(rr), pl: num(rr * risk), dir: sel(r.pick(['Long', 'Short'])), sess: sel(session), mist: multi(mistakes), tags: multi(aPlus ? ['A+ setup'] : []) },
      });
    }
  }
  return {
    name: 'London scalper',
    about: '~1,200 trades in a year, 3–7 a day on 1–5m charts, 0.5% risk, small targets. Has a "Mistakes" column.',
    properties,
    records,
    planted: { bestSetup: 'ORB', worstSetup: 'Fade', worstSession: 'Asian', badTag: 'Overtrading', goodTag: 'A+ setup', mapping: { setup: 'Strategy', currency_pair: 'Symbol', result_r: 'R', trading_session: 'Session', profit_loss_percentage: 'P&L %', risk_percentage: 'Risk %' } },
  };
}

/** 2. Swing trader: few trades, big targets, "Confluences" and "Emotions" columns. */
function swing(): SimJournal {
  const r = rng(2);
  const properties = [
    P('name', 'Trade', 'title'), P('d', 'Trade Date', 'date'), P('pair', 'Pair', 'select'), P('setup', 'Setup', 'select'), P('risk', 'Risk', 'number'), P('rm', 'R Multiple', 'number'),
    P('res', 'Result', 'number'), P('tf', 'Timeframe', 'select'), P('conf', 'Confluences', 'multi_select'), P('emo', 'Emotions', 'multi_select'), P('notes', 'Notes', 'text'),
  ];
  const records: SourceRecord[] = [];
  const days = weekdays('2023-01-02');
  for (let i = 0; i < 220; i++) {
    let d = '';
    for (let skip = 1 + Math.floor(r.next() * 6); skip > 0; skip--) d = days.next().value!;
    const setup = r.chance(0.5) ? 'Breakout retest' : 'Range reversal';
    const weekly = r.chance(0.35);
    const fomo = r.chance(0.15);
    const conf = [...(weekly ? ['Weekly level'] : []), ...(r.chance(0.5) ? ['Trend aligned'] : []), ...(r.chance(0.3) ? ['Divergence'] : [])];
    const emo = fomo ? ['FOMO'] : r.chance(0.5) ? ['Calm'] : ['Impatient'];
    const win = (setup === 'Breakout retest' ? 0.42 : 0.26) + (weekly ? 0.15 : 0) + (fomo ? -0.2 : 0);
    const rm = outcome(r, win, 3);
    records.push({
      id: `swing-${i}`,
      values: { name: text(`${setup} ${d}`), d: date(d), pair: sel(r.pick(['EURUSD', 'GBPJPY', 'AUDUSD', 'USDCAD', 'EURJPY'])), setup: sel(setup), risk: num(1), rm: num(rm), res: num(rm), tf: sel(r.pick(['H4', 'Daily'])), conf: multi(conf), emo: multi(emo), notes: text(r.chance(0.3) ? 'Held through news.' : '') },
    });
  }
  return {
    name: 'Swing trader',
    about: '~220 trades over 3 years on H4/Daily, 1% risk, 3R targets, 30–45% win rate. "Confluences" and "Emotions" columns.',
    properties,
    records,
    planted: { bestSetup: 'Breakout retest', worstSetup: 'Range reversal', goodTag: 'Weekly level', badTag: 'FOMO', mapping: { setup: 'Setup', result_r: 'R Multiple', timeframe: 'Timeframe', currency_pair: 'Pair' } },
  };
}

/** 3. Backtester: hundreds of backtests of one setup, fewer live trades that skip the retest. */
function backtester(): SimJournal {
  const r = rng(3);
  const properties = [
    P('d', 'Date', 'date'), P('pair', 'Pair', 'select'), P('setup', 'Setup', 'select'), P('risk', 'Risk', 'number'), P('rr', 'R', 'number'), P('pl', 'P/L', 'number'),
    P('st', 'Trade Status', 'select'), P('why', 'Missed Reason', 'select'), P('tech', 'Technical', 'multi_select'), P('psy', 'Psychology', 'multi_select'),
  ];
  const records: SourceRecord[] = [];
  const days = weekdays('2024-01-01');
  const add = (status: 'Taken' | 'Missed' | 'Backtest', retestShare: number) => {
    const d = days.next().value!;
    const retest = r.chance(retestShare);
    const early = status === 'Taken' && !retest && r.chance(0.7);
    const win = early ? 0.22 : retest ? 0.6 : 0.4;
    const rr = outcome(r, win, 2);
    records.push({
      id: `bt-${records.length}`,
      values: {
        d: date(d), pair: sel(r.pick(['EURUSD', 'GBPUSD'])), setup: sel('London Breakout'), risk: num(status === 'Backtest' ? 1 : 0.5), rr: num(rr), pl: num(rr * (status === 'Backtest' ? 1 : 0.5)),
        st: sel(status), why: sel(status === 'Missed' ? r.pick(['Hesitated', 'Away from screen']) : null),
        tech: multi([...(retest ? ['Retest confirmed'] : []), ...(r.chance(0.5) ? ['Asia range'] : [])]), psy: multi(early ? ['Early entry'] : r.chance(0.5) ? ['Patient'] : []),
      },
    });
  };
  for (let i = 0; i < 500; i++) add('Backtest', 0.7);
  for (let i = 0; i < 80; i++) add('Taken', 0.2);
  for (let i = 0; i < 25; i++) add('Missed', 0.6);
  return {
    name: 'Backtester',
    about: '500 backtests and 80 live trades of one setup, plus 25 missed. Live trades often skip the retest the backtests rely on.',
    properties,
    records,
    planted: { gapTag: 'Retest confirmed', badTag: 'Early entry', mapping: { trade_status: 'Trade Status', missed_reason: 'Missed Reason', result_r: 'R', profit_loss_percentage: 'P/L' } },
  };
}

/** 4. ICT / SMC intraday: "Model" instead of setup, "Killzone" instead of session, "RR" for the result. */
function ict(): SimJournal {
  const r = rng(4);
  const properties = [
    P('name', 'Name', 'title'), P('d', 'Date', 'date'), P('pair', 'Pair', 'select'), P('model', 'Model', 'select'), P('tf', 'Entry TF', 'select'), P('kz', 'Killzone', 'select'),
    P('risk', 'Risk', 'number'), P('rr', 'RR', 'number'), P('pnl', 'PnL', 'number'), P('conf', 'Confluence', 'multi_select'), P('emo', 'Emotions', 'multi_select'),
  ];
  const models = { 'Silver Bullet': 0.5, 'Judas Swing': 0.3, 'Turtle Soup': 0.4 } as const;
  const records: SourceRecord[] = [];
  const days = weekdays('2025-03-03');
  for (let i = 0; i < 400; i++) {
    const d = r.chance(0.6) ? days.next().value! : (records.length ? (records[records.length - 1].values.d as { start: string }).start : days.next().value!);
    const model = r.pick(Object.keys(models)) as keyof typeof models;
    const kz = r.pick(['London', 'NY AM', 'NY AM', 'NY PM']);
    const smt = r.chance(0.3);
    const conf = [r.pick(['Liquidity sweep', 'FVG', 'Order block']), ...(smt ? ['SMT divergence'] : [])];
    const win = models[model] + (smt ? 0.15 : 0) + (kz === 'NY PM' ? -0.25 : 0);
    const rr = outcome(r, win, 2.5);
    records.push({
      id: `ict-${i}`,
      values: { name: text(`${model}`), d: date(d), pair: sel(r.pick(['EURUSD', 'GBPUSD', 'NAS100', 'XAUUSD'])), model: sel(model), tf: sel(r.pick(['1m', '5m', '15m'])), kz: sel(kz), risk: num(1), rr: num(rr), pnl: num(rr), conf: multi(conf), emo: multi(r.chance(0.2) ? ['Anxious'] : ['Confident']) },
    });
  }
  return {
    name: 'ICT / SMC intraday',
    about: '400 trades on 1–15m in killzones, models like Silver Bullet. Columns use ICT words: Model, Killzone, RR, Confluence.',
    properties,
    records,
    planted: { bestSetup: 'Silver Bullet', worstSetup: 'Judas Swing', goodTag: 'SMT divergence', worstSession: 'NY PM', mapping: { setup: 'Model', trading_session: 'Killzone', result_r: 'RR', timeframe: 'Entry TF', profit_loss_percentage: 'PnL' } },
  };
}

/** 5. Messy beginner: text columns, mixed pair spellings, typos in setups, no R column, gaps. */
function messy(): SimJournal {
  const r = rng(5);
  const properties = [P('name', 'trade', 'title'), P('d', 'date', 'date'), P('pair', 'pair', 'text'), P('setup', 'setup', 'text'), P('res', 'result %', 'number'), P('risk', 'risk', 'number'), P('notes', 'notes', 'text')];
  const records: SourceRecord[] = [];
  const days = weekdays('2025-06-02');
  for (let i = 0; i < 150; i++) {
    const d = days.next().value!;
    const good = r.chance(0.5);
    const setup = good ? r.pick(['3 Touch', '3 touch', '3-touch ', 'three touch']) : r.pick(['Breakout', 'breakout', '']);
    const risk = r.chance(0.85) ? 1 : null;
    const rr = outcome(r, good ? 0.55 : 0.35, 1.8);
    records.push({
      id: `messy-${i}`,
      values: { name: text(`Trade ${i + 1}`), d: date(d), pair: text(r.pick(['eurusd', 'EUR/USD', 'EUR USD', 'gbpusd', 'GBP/USD'])), setup: text(setup), res: num(rr * (risk ?? 1)), risk: num(risk), notes: text(r.chance(0.2) ? 'felt rushed' : '') },
    });
  }
  return {
    name: 'Messy beginner',
    about: '150 trades typed by hand: text columns, "EUR/USD" vs "eurusd", setup typos, no R column, some risk missing.',
    properties,
    records,
    planted: { bestSetup: '3 Touch', worstSetup: 'Breakout', mapping: { setup: 'setup', currency_pair: 'pair', profit_loss_percentage: 'result %', risk_percentage: 'risk' } },
  };
}

/** 6. Indices and gold: non-FX instruments, Behaviour / Technical columns. */
function indices(): SimJournal {
  const r = rng(6);
  const properties = [
    P('d', 'Date', 'date'), P('ins', 'Instrument', 'select'), P('setup', 'Setup', 'select'), P('risk', 'Risk %', 'number'), P('rr', 'R', 'number'), P('pl', 'P/L %', 'number'),
    P('dir', 'Direction', 'select'), P('tf', 'Timeframe', 'select'), P('sess', 'Session', 'select'), P('beh', 'Behaviour', 'multi_select'), P('tech', 'Technical', 'multi_select'),
  ];
  const records: SourceRecord[] = [];
  const days = weekdays('2025-01-06');
  for (let i = 0; i < 300; i++) {
    const d = days.next().value!;
    const ins = r.pick(['NAS100', 'US30', 'XAUUSD', 'GER40']);
    const dir = r.pick(['Long', 'Short']);
    const followed = r.chance(0.6);
    const revenge = !followed && r.chance(0.3);
    const setup = r.pick(['Opening drive', 'VWAP reclaim', 'Gap fill']);
    const win = 0.45 + (followed ? 0.1 : 0) + (revenge ? -0.25 : 0) + (ins === 'NAS100' && dir === 'Short' ? -0.15 : 0) + (setup === 'Opening drive' ? 0.05 : setup === 'Gap fill' ? -0.08 : 0);
    const rr = outcome(r, win, 1.8);
    records.push({
      id: `idx-${i}`,
      values: {
        d: date(d), ins: sel(ins), setup: sel(setup), risk: num(0.5), rr: num(rr), pl: num(rr * 0.5), dir: sel(dir), tf: sel(r.pick(['1m', '5m'])), sess: sel(r.pick(['London', 'New York'])),
        beh: multi([followed ? 'Followed plan' : revenge ? 'Revenge trading' : 'Hesitation']), tech: multi(r.chance(0.5) ? ['Above VWAP'] : ['Below VWAP']),
      },
    });
  }
  return {
    name: 'Indices & gold',
    about: '300 trades on NAS100, US30, XAUUSD and GER40 with Behaviour and Technical columns. Shorting NAS100 loses.',
    properties,
    records,
    planted: { bestSetup: 'Opening drive', worstSetup: 'Gap fill', goodTag: 'Followed plan', badTag: 'Revenge trading', mapping: { currency_pair: 'Instrument', setup: 'Setup', behaviour_tags: 'Behaviour', technical_tags: 'Technical' } },
  };
}

/** Simulated journals are Notion databases, so every row is a page with its own link. */
const asNotion = (make: () => SimJournal) => () => {
  const j = make();
  return { ...j, records: j.records.map((r) => ({ ...r, url: `https://www.notion.so/${r.id}` })) };
};

export const JOURNALS: (() => SimJournal)[] = [scalper, swing, backtester, ict, messy, indices].map(asNotion);
