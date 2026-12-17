import { momentDay, type Moment } from '../moments/moments';
import { isMissed, isOpen, isTaken } from '../trades/status';
import type { StandardTrade } from '../trades/types';

/** Long / Short / Neutral: the words traders write in their forecasts. */
export const BIASES = ['Long', 'Short', 'Neutral'] as const;
export type Bias = (typeof BIASES)[number];

/** One pair in a day's forecast. */
export interface ForecastPair {
  pair: string;
  bias: Bias | null;
  /** Setups you're looking for on this pair. Empty = any setup. */
  setups: string[];
  plan: string;
  /** Screenshots on the Notion page under this pair. */
  charts?: number;
  images?: ForecastImage[];
}

/** A chart on a forecast page; Notion's link to it lasts an hour. */
export interface ForecastImage {
  url: string;
  name?: string;
}

/** "[image] <url>\t<caption>" (or a bare "[image]") → the chart, or null for any other line. */
function imageOf(line: string): ForecastImage | null {
  if (!line.startsWith('[image]')) return null;
  const [url, name] = line.slice(7).trim().split('\t');
  return url ? { url, ...(name && { name }) } : { url: '' };
}

/** A day's forecast page in Notion. */
export interface Forecast {
  id: string;
  url?: string;
  date: string;
  /** Absent when only the dates were loaded (the calendar). */
  pairs?: ForecastPair[];
  /** Shared: anyone with its link can view it (see server/notion/forecastShare.ts). */
  published?: boolean;
  /** Notes for the whole day, read with the pairs. */
  day?: { notes: string; charts: number; images?: ForecastImage[] };
  /** Later notes in the day ("Update · 14:30"), oldest first. */
  updates?: ForecastUpdate[];
}

/** A note added later in the day, as the market moves. */
export interface ForecastUpdate {
  time: string;
  notes: string;
  charts: number;
  images?: ForecastImage[];
}

/** "Update · 14:30" heading → "14:30"; null for any other line. */
export const updateTime = (line: string) => /^update\s*[·:\-–]\s*(\d{1,2}:\d{2})$/i.exec(line.trim())?.[1] ?? null;
export const updateHeading = (time: string) => `Update · ${time}`;

/** "EUR JPY", "eur/jpy", "EURJPY" → "EURJPY". */
export const pairKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

const BIAS_WORDS: Record<string, Bias> = { long: 'Long', buy: 'Long', bullish: 'Long', short: 'Short', sell: 'Short', bearish: 'Short', neutral: 'Neutral', range: 'Neutral' };
// "Pair #1) EURJPY – Short", "EUR JPY - Short", "XAUUSD — Long", "US30 - Short"
const HEADER = /^(?:pair\s*#?\d*\)?\s*)?([A-Za-z]{3}\s?\/?\s?[A-Za-z]{3}|[A-Za-z]{2,3}\d{2,3})\s*(?:[-–—:]\s*([A-Za-z]+))?\s*$/i;
// Only real currency (and metal) codes count, so a one-word line like "Weekly" isn't read as a pair.
const CODES = new Set('USD EUR GBP JPY CHF CAD AUD NZD XAU XAG SEK NOK DKK MXN ZAR TRY SGD HKD CNH PLN HUF CZK BTC ETH'.split(' '));

/** A pair heading line, or null. Used to read forecasts back, including ones written by hand in Notion. */
export function parsePairHeader(line: string): { pair: string; bias: Bias | null } | null {
  const m = HEADER.exec(line.trim());
  if (!m) return null;
  const key = pairKey(m[1]);
  if (/^[A-Z]{6}$/.test(key) && !(CODES.has(key.slice(0, 3)) && CODES.has(key.slice(3)))) return null;
  const bias = m[2] ? BIAS_WORDS[m[2].toLowerCase()] ?? null : null;
  if (m[2] && !bias) return null;
  return { pair: key, bias };
}

export const SETUPS_PREFIX = 'Setups:';

/** Text lines of a forecast page (headings and paragraphs, in order) → its pairs. Images count as "[image]". */
/** Heading of the notes for the whole day on a Forecast page. */
export const DAY_HEADING = 'The day';

export function parseForecastLines(lines: string[]): ForecastPair[] {
  const out: ForecastPair[] = [];
  let inDay = false;
  for (const raw of lines) {
    const line = raw.trim();
    const head = parsePairHeader(line);
    if (head) {
      out.push({ ...head, setups: [], plan: '', charts: 0 });
      inDay = false;
      continue;
    }
    // Notes for the whole day (and later updates) belong to no pair, until the next pair heading.
    if (line.toLowerCase() === DAY_HEADING.toLowerCase() || updateTime(line)) inDay = true;
    const cur = inDay ? undefined : out.at(-1);
    if (!cur || !line) continue;
    const img = imageOf(line);
    if (img) {
      cur.charts = (cur.charts ?? 0) + 1;
      if (img.url) cur.images = [...(cur.images ?? []), img];
    }
    else if (line.toLowerCase().startsWith(SETUPS_PREFIX.toLowerCase())) cur.setups = line.slice(SETUPS_PREFIX.length).split(',').map((s) => s.trim()).filter(Boolean);
    else if (!/^(grade:?|higher risk|lower risk|my forecasts \(screenshots\)|table of contents)$/i.test(line)) cur.plan = cur.plan ? `${cur.plan}\n${line}` : line;
  }
  return out;
}

/** The notes under every "The day" heading, up to the next pair; undefined when there are none. */
export function parseForecastDay(lines: string[]): Forecast['day'] {
  const notes: string[] = [];
  let charts = 0;
  const images: ForecastImage[] = [];
  let inDay = false;
  let found = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (parsePairHeader(line) || updateTime(line)) inDay = false;
    else if (line.toLowerCase() === DAY_HEADING.toLowerCase()) inDay = found = true;
    else if (inDay && imageOf(line)) {
      charts++;
      if (imageOf(line)!.url) images.push(imageOf(line)!);
    }
    else if (inDay && line) notes.push(line);
  }
  return found ? { notes: notes.join('\n'), charts, ...(images.length && { images }) } : undefined;
}

/** The "Update · HH:MM" sections of a forecast page, each up to the next heading. */
export function parseForecastUpdates(lines: string[]): ForecastUpdate[] {
  const out: ForecastUpdate[] = [];
  let cur: ForecastUpdate | null = null;
  for (const raw of lines) {
    const line = raw.trim();
    const time = updateTime(line);
    if (time) out.push((cur = { time, notes: '', charts: 0 }));
    else if (parsePairHeader(line) || line.toLowerCase() === DAY_HEADING.toLowerCase()) cur = null;
    else if (cur && imageOf(line)) {
      cur.charts++;
      if (imageOf(line)!.url) cur.images = [...(cur.images ?? []), imageOf(line)!];
    } else if (cur && line) cur.notes = cur.notes ? `${cur.notes}\n${line}` : line;
  }
  return out;
}

export type PairOutcome = { kind: 'taken'; r: number } | { kind: 'missed'; r: number } | { kind: 'avoided' } | { kind: 'none' };

const samePair = (a: string, b: string) => pairKey(a) === pairKey(b);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const fits = (f: ForecastPair, setup: string | null | undefined) => !f.setups.length || f.setups.some((s) => norm(s) === norm(setup ?? ''));

/** What became of one forecast pair on its day: a trade taken, a trade missed, a Moment avoided, or nothing. */
export function pairOutcome(f: ForecastPair, date: string, trades: StandardTrade[], moments: Moment[]): PairOutcome {
  const day = trades.filter((t) => t.trade_date === date && samePair(t.currency_pair, f.pair) && fits(f, t.setup));
  const taken = day.filter((t) => isTaken(t) || isOpen(t));
  if (taken.length) return { kind: 'taken', r: taken.reduce((a, t) => a + (isOpen(t) ? 0 : t.result_r), 0) };
  const missed = day.filter(isMissed);
  if (missed.length) return { kind: 'missed', r: missed.reduce((a, t) => a + t.result_r, 0) };
  if (moments.some((m) => m.type === 'Avoided' && momentDay(m) === date && m.pair && samePair(m.pair, f.pair) && fits(f, m.setup))) return { kind: 'avoided' };
  return { kind: 'none' };
}

export interface SetupRow {
  setup: string;
  forecast: number;
  taken: number;
  missed: number;
  avoided: number;
}

export interface ForecastWeek {
  days: number;
  forecast: number;
  taken: { count: number; r: number };
  missed: { count: number; r: number };
  avoided: number;
  bySetup: SetupRow[];
  /** Trades taken on forecast days that were in that day's forecast. */
  inside: StandardTrade[];
  /** Trades taken on forecast days that weren't in that day's forecast. */
  unplanned: StandardTrade[];
}

/** Forecast against what you did, over a period. Each pair counts once per setup it named ("Any setup" if none). */
export function forecastWeek(forecasts: Forecast[], trades: StandardTrade[], moments: Moment[]): ForecastWeek {
  const rows = new Map<string, SetupRow>();
  const res: ForecastWeek = { days: 0, forecast: 0, taken: { count: 0, r: 0 }, missed: { count: 0, r: 0 }, avoided: 0, bySetup: [], inside: [], unplanned: [] };
  for (const fc of forecasts) {
    const pairs = fc.pairs ?? [];
    if (!pairs.length) continue;
    res.days++;
    for (const p of pairs) {
      const o = pairOutcome(p, fc.date, trades, moments);
      res.forecast++;
      if (o.kind === 'taken') (res.taken.count++, (res.taken.r += o.r));
      if (o.kind === 'missed') (res.missed.count++, (res.missed.r += o.r));
      if (o.kind === 'avoided') res.avoided++;
      for (const setup of p.setups.length ? p.setups : ['Any setup']) {
        const row = rows.get(setup) ?? { setup, forecast: 0, taken: 0, missed: 0, avoided: 0 };
        row.forecast++;
        if (o.kind !== 'none') row[o.kind]++;
        rows.set(setup, row);
      }
    }
    for (const t of trades.filter((x) => x.trade_date === fc.date && isTaken(x))) (pairs.some((p) => samePair(p.pair, t.currency_pair) && fits(p, t.setup)) ? res.inside : res.unplanned).push(t);
  }
  res.bySetup = [...rows.values()].sort((a, b) => b.forecast - a.forecast);
  return res;
}
