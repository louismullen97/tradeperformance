import { setupKey } from '../analytics/strategy';
import type { StandardTrade } from '../trades/types';

/** A short video kept as knowledge: tagged with the same names as trades, so it comes back with them. */
export interface Clip {
  id: string;
  kind: 'video';
  title: string;
  /** "Why is this worth remembering?" */
  note: string;
  tags: string[];
  /** Where it came from, e.g. "Sunday breakdown"; asked once per session, never required. */
  source: { label: string | null };
  /** YYYY-MM-DD captured. */
  day: string;
  /** images row of the video and its poster; null until uploaded (the video waits in this browser). */
  media_id: string | null;
  poster_id: string | null;
  /** Seconds. */
  duration: number;
  page_id: string | null;
  /** trim: [start, end] seconds of an added video longer than a clip (full: its whole length); ext: file type for downloads. */
  props: { trim?: [number, number]; full?: number; ext?: string };
  version: number | null;
  updated_at: string;
  deleted_at?: string | null;
}

export const MAX_CLIP_SECONDS = 120;
export const CLIP_SOURCES = ['Sunday breakdown', 'Midweek review', 'Trade recap', 'Webinar', 'Discord video'];

const json = (v: unknown, fallback: unknown) => {
  if (typeof v !== 'string') return v ?? fallback;
  try {
    return JSON.parse(v);
  } catch {
    return fallback;
  }
};

/** A `clips` database row as the app holds it. */
export function clipFrom(s: Record<string, unknown>): Clip {
  const tags = json(s.tags, []);
  const source = json(s.source, {}) as { label?: unknown };
  const props = json(s.props, {}) as Clip['props'];
  return {
    id: String(s.id),
    kind: 'video',
    title: String(s.title ?? ''),
    note: String(s.note ?? ''),
    tags: Array.isArray(tags) ? tags.map(String) : [],
    source: { label: typeof source?.label === 'string' ? source.label : null },
    day: String(s.day ?? ''),
    media_id: (s.media_id as string | null) ?? null,
    poster_id: (s.poster_id as string | null) ?? null,
    duration: Number(s.duration) || 0,
    page_id: (s.page_id as string | null) ?? null,
    props: props && typeof props === 'object' ? props : {},
    version: s.version == null ? null : Number(s.version),
    updated_at: String(s.updated_at ?? ''),
    deleted_at: (s.deleted_at as string | null) ?? null,
  };
}

const same = (a: string, b: string) => setupKey(a) === setupKey(b);
/** Trade fields that hold what went wrong (mistakes, psychology); these rank above other tags. */
const MISTAKE_FIELD = /negative|psycholog|behaviour|mistake/;

/** Clips that match a trade: its setup first, then its mistakes, then other tags. Newest first within a rank. */
export function relatedClips(trade: StandardTrade, clips: Clip[]): Clip[] {
  const setup = trade.setup ?? '';
  const fields = Object.entries(trade.optional ?? {}).filter(([, v]) => Array.isArray(v)) as [string, unknown[]][];
  const score = (c: Clip) =>
    c.tags.reduce((s, tag) => {
      if (setup && same(tag, setup)) return s + 3;
      const field = fields.find(([, v]) => v.some((x) => same(String(x), tag)));
      return field ? s + (MISTAKE_FIELD.test(field[0]) ? 2 : 1) : s;
    }, 0);
  return clips
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || b.c.day.localeCompare(a.c.day))
    .map((x) => x.c);
}

/** Clips tagged with a setup, newest first. */
export const clipsForSetup = (setup: string, clips: Clip[]) => clips.filter((c) => c.tags.some((t) => same(t, setup))).sort((a, b) => b.day.localeCompare(a.day));

/** Tags to offer on a clip: those already on clips, then setups, then the trade tags used most. */
export function clipTagOptions(trades: StandardTrade[], clips: Clip[]): string[] {
  const counts = new Map<string, number>();
  const add = (t: string, n: number) => {
    const name = t.trim();
    if (!name) return;
    const key = [...counts.keys()].find((k) => same(k, name)) ?? name;
    counts.set(key, (counts.get(key) ?? 0) + n);
  };
  for (const c of clips) for (const t of c.tags) add(t, 1000);
  for (const t of trades) {
    if (t.setup) add(t.setup, 100);
    for (const v of Object.values(t.optional ?? {})) if (Array.isArray(v)) for (const x of v) add(String(x), 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([t]) => t);
}

/** Tag pills for the Knowledge list: most used first. */
export function tagCounts(clips: Clip[]): { tag: string; count: number }[] {
  const by = new Map<string, number>();
  for (const c of clips) for (const t of c.tags) by.set(t, (by.get(t) ?? 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag, count]) => ({ tag, count }));
}

/** The best format this browser can record: MP4 first (plays everywhere, seeks properly), else WebM. */
export function pickMime(supported: (type: string) => boolean): string {
  return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(supported) ?? '';
}

export const fmtLength = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
/** Edit distance, stopping early past `max`: catches "Weak entry candel" against "Weak Entry Candle". */
function near(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...cur) > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}

/** Tags like what's being typed, best first: same letters, starts with, a word starts with, contains, then near misspellings. */
export function findTags(query: string, options: string[], limit = 8): string[] {
  const q = key(query);
  if (!q) return [];
  const rank = (t: string) => {
    const k = key(t);
    if (k === q) return 0;
    if (k.startsWith(q)) return 1;
    if (t.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.startsWith(query.trim().toLowerCase().split(/\s+/)[0] ?? q))) return 2;
    if (k.includes(q)) return 3;
    return q.length >= 4 && near(k, q, q.length >= 8 ? 2 : 1) ? 4 : 9;
  };
  return options.map((t, i) => [t, rank(t), i] as const).filter(([, r]) => r < 9).sort((a, b) => a[1] - b[1] || a[2] - b[2]).slice(0, limit).map(([t]) => t);
}

/** The existing tag a typed name means (any case, spacing or punctuation), if there is one. */
export const existingTag = (typed: string, options: string[]) => options.find((t) => key(t) === key(typed));

/** Tags used on the clips you touched most recently, for one-tap reuse. */
export function recentClipTags(clips: Clip[], limit = 6): string[] {
  const out: string[] = [];
  for (const c of [...clips].sort((a, b) => b.updated_at.localeCompare(a.updated_at))) for (const t of c.tags) if (!out.some((x) => same(x, t))) out.push(t);
  return out.slice(0, limit);
}
