import { formatPair, samePair } from '../trades/pair';
import { docText } from '../pages/pages';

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

/** An idea for changing the plan, parked until the quarterly review decides it. */
export interface Parked {
  id: string;
  text: string;
  /** Where it came from, e.g. "Week 52 · Sunday". */
  from: string;
  day: string;
  status: 'parked' | 'accepted' | 'dropped';
  /** A rule proposed from a Knowledge topic: management (read during the trade) or entry. */
  kind?: 'management' | 'entry';
}

export interface QuarterGaps {
  weeks: number;
  /** How often each part was the gap, most first. */
  parts: { part: GapPart; n: number }[];
  /** Each week with Mark's pairs: how many you were aligned on. */
  alignment: { weekOf: string; aligned: number; total: number }[];
  notes: { weekOf: string; pair: string; parts: GapPart[]; note: string }[];
}

/** The quarter's weekends added up: which part of the read keeps being the gap, and alignment with Mark over time. */
export function quarterGaps(weeks: Weekend[], start: string, end: string): QuarterGaps {
  const inQ = weeks.filter((w) => w.weekOf >= start && w.weekOf <= end).sort((a, b) => a.weekOf.localeCompare(b.weekOf));
  const n = new Map<GapPart, number>();
  const notes: QuarterGaps['notes'] = [];
  const alignment: QuarterGaps['alignment'] = [];
  for (const w of inQ) {
    const rows = compareWeek(w).filter((r) => r.mark);
    if (rows.length) alignment.push({ weekOf: w.weekOf, aligned: rows.filter((r) => r.result === 'agree').length, total: rows.length });
    for (const r of rows) {
      const g = r.result === 'different' || r.result === 'missed' ? w.gaps[r.pair] : undefined;
      if (!g || (!g.parts.length && !g.note.trim())) continue;
      for (const p of g.parts) n.set(p, (n.get(p) ?? 0) + 1);
      notes.push({ weekOf: w.weekOf, pair: r.pair, parts: g.parts, note: g.note.trim() });
    }
  }
  return { weeks: inQ.length, parts: [...n].map(([part, c]) => ({ part, n: c })).sort((a, b) => b.n - a.n), alignment, notes };
}

const CCY = new Set(['EUR', 'USD', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF', 'XAU', 'XAG', 'SGD', 'HKD', 'NOK', 'SEK', 'ZAR', 'MXN', 'TRY', 'CNH', 'BTC', 'ETH']);
const INDEX = /^(NAS100|US30|US100|US500|SPX500|GER40|DE40|UK100|JP225|USOIL|UKOIL)\b/;
/** A pair at the start of a short line ("EUR/USD – long", "GBPJPY"), in Taurus's spelling; '' when there isn't one. */
export function pairAtStart(line: string): string {
  const s = line.trim().replace(/^[#*•\-–\d.)\s]+/, '').toUpperCase();
  const fx = s.match(/^([A-Z]{3})\s?[/\-]?\s?([A-Z]{3})(?![A-Z])/);
  if (fx && CCY.has(fx[1]) && CCY.has(fx[2])) return formatPair(fx[1] + fx[2]);
  return s.match(INDEX)?.[1] ?? '';
}
const biasIn = (s: string): Bias | null => {
  const long = s.search(/\b(long|bull(ish)?|buys?)\b/i);
  const short = s.search(/\b(short|bear(ish)?|sells?)\b/i);
  if (long < 0 && short < 0) return null;
  return short < 0 || (long >= 0 && long < short) ? 'Long' : 'Short';
};

/**
 * A forecast page written in Knowledge, as weekend entries: a short line starting with a pair begins that pair's
 * entry (its nested blocks and the blocks after it are its notes). Anything before the first pair stays as a
 * pair-less entry, so nothing written is lost.
 */
export function pageToEntries(doc: unknown[]): Entry[] {
  const out: Entry[] = [];
  let cur: Entry | null = null;
  for (const b of doc) {
    const own = docText([{ ...(b as object), children: [] }]);
    const pair = own.length <= 60 ? pairAtStart(own) : '';
    if (pair) {
      const children = ((b as { children?: unknown[] }).children ?? []) as unknown[];
      cur = { ...blankEntry(pair), bias: biasIn(own), doc: [...children] };
      out.push(cur);
      continue;
    }
    if (!cur) out.push((cur = blankEntry()));
    cur.doc.push(b);
  }
  // No direction on the pair's own line: take it from the first lines of its notes.
  return out.map((e) => ({ ...e, bias: e.bias ?? (e.pair ? biasIn(docText(e.doc).slice(0, 200)) : null), text: docText(e.doc) })).filter((e) => e.pair || e.text || e.doc.length);
}
