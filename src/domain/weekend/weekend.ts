import { formatPair, samePair } from '../trades/pair';

/**
 * The weekend forecast: three pages a week, each its own forecast. Friday's scan and Saturday's forecast are yours
 * (Saturday may change your mind), Sunday is Mark's breakdown (SMB). Sunday compares Mark's pairs with your latest
 * page and records where each gap was, so the quarterly review can count them.
 */
export type Bias = 'Long' | 'Short' | 'Neutral';
export type Day = 'fri' | 'sat' | 'sun';
export const DAYS: { key: Day; label: string }[] = [
  { key: 'fri', label: 'Friday' },
  { key: 'sat', label: 'Saturday' },
  { key: 'sun', label: 'Sunday · Mark' },
];

export interface Entry {
  id: string;
  pair: string;
  bias: Bias | null;
  setup: string;
  /** Notes and pasted photos (BlockNote). */
  doc: unknown[];
  text: string;
}

export const GAP_PARTS = ['Context', 'Structure', 'Location', 'Trigger', 'Timing'] as const;
export type GapPart = (typeof GAP_PARTS)[number];
export interface Gap {
  parts: GapPart[];
  note: string;
}

export interface Weekend {
  /** Monday of the week being forecast, YYYY-MM-DD. */
  weekOf: string;
  sheets: Record<Day, Entry[]>;
  /** When each page was marked complete, ISO time. */
  done: Partial<Record<Day, string>>;
  /** Where each gap with Mark was, keyed by pair (formatted). */
  gaps: Record<string, Gap>;
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const local = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (day: string, n: number) => {
  const d = local(day);
  return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};

/** Friday to Sunday forecast the coming week; Monday to Thursday belong to the current one. */
export function weekOf(now = new Date()): string {
  const dow = now.getDay();
  const toMonday = dow === 0 ? 1 : dow >= 5 ? 8 - dow : 1 - dow;
  return ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + toMonday));
}

/** ISO week number of a Monday. */
export function weekNumber(monday: string): number {
  const year = local(addDays(monday, 3)).getFullYear(); // the week's Thursday decides its year
  const jan4 = new Date(year, 0, 4);
  const week1 = new Date(year, 0, 4 - ((jan4.getDay() + 6) % 7));
  return 1 + Math.round((local(monday).getTime() - week1.getTime()) / (7 * 86_400_000));
}

/** The page the day opens on. */
export const dayFor = (now = new Date()): Day => (now.getDay() === 6 ? 'sat' : now.getDay() === 0 ? 'sun' : 'fri');

/** A new week: this weekend's if there's none yet, otherwise the week after the latest. */
export function nextWeek(weeks: string[], now = new Date()): string {
  const latest = [...weeks].sort().at(-1);
  const current = weekOf(now);
  return !latest || latest < current ? current : addDays(latest, 7);
}

export const blankWeekend = (week: string): Weekend => ({ weekOf: week, sheets: { fri: [], sat: [], sun: [] }, done: {}, gaps: {} });
export const blankEntry = (pair = ''): Entry => ({ id: crypto.randomUUID(), pair: formatPair(pair), bias: null, setup: '', doc: [], text: '' });

/** Saturday starts from Friday's pairs: same pair, direction and setup, notes left for the new look. */
export const carryOver = (from: Entry[]): Entry[] => from.filter((e) => e.pair).map((e) => ({ ...blankEntry(e.pair), bias: e.bias, setup: e.setup }));

/** Reads what's stored, including the first version's single watchlist (rows with a bias and Mark's read). */
export function fromStored(v: unknown, week: string): Weekend {
  const w = v as Partial<Weekend> & { rows?: { pair: string; bias: Bias | null; why?: string; setup?: string; fromMark?: boolean; mark?: { bias: Bias | null; note: string } | null }[] };
  if (!w) return blankWeekend(week);
  if (w.sheets) return { ...blankWeekend(week), ...w, sheets: { ...blankWeekend(week).sheets, ...w.sheets } };
  const out = blankWeekend(week);
  const text = (s = '') => ({ doc: s ? [{ type: 'paragraph', content: s }] : [], text: s });
  for (const r of w.rows ?? []) {
    if (!r.fromMark) out.sheets.fri.push({ ...blankEntry(r.pair), bias: r.bias, setup: r.setup ?? '', ...text(r.why) });
    if (r.mark) out.sheets.sun.push({ ...blankEntry(r.pair), bias: r.mark.bias, ...text(r.mark.note) });
  }
  return out;
}

export type Compare = 'agree' | 'different' | 'missed' | 'mine';
export const COMPARE_LABEL: Record<Compare, string> = { agree: 'Aligned', different: 'Different read', missed: 'Missed pair', mine: 'Only mine' };

/** Your latest page: Saturday once it has pairs, otherwise Friday. */
export const myLatest = (w: Weekend): Entry[] => (w.sheets.sat.some((e) => e.pair) ? w.sheets.sat : w.sheets.fri).filter((e) => e.pair);

/** Mark's pairs against your latest page: aligned, a different read, a pair you missed, or one only you had. */
export function compareWeek(w: Weekend): { pair: string; mine: Entry | null; mark: Entry | null; result: Compare }[] {
  const mine = myLatest(w);
  const mark = w.sheets.sun.filter((e) => e.pair);
  const rows: { pair: string; mine: Entry | null; mark: Entry | null; result: Compare }[] = mark.map((m) => {
    const me = mine.find((e) => samePair(e.pair, m.pair)) ?? null;
    const result: Compare = !me ? 'missed' : me.bias && m.bias && me.bias !== m.bias ? 'different' : 'agree';
    return { pair: m.pair, mine: me, mark: m, result };
  });
  for (const me of mine) if (!mark.some((m) => samePair(m.pair, me.pair))) rows.push({ pair: me.pair, mine: me, mark: null, result: 'mine' });
  return rows;
}
