import type { FieldDefinition } from '../fields/types';
import type { SourceKind } from '../source/types';

/**
 * Moments: what you notice during the session (a setup taken, skipped or being watched, or a thought),
 * one row each in a Daily Log database. Captured in seconds; the reflection questions can wait.
 */
export const MOMENT_TYPES = ['Thought', 'Watching', 'Avoided', 'Took'] as const;
export type MomentType = (typeof MOMENT_TYPES)[number];

export const MOMENT_OUTCOMES = ['Good skip', 'Missed', "Didn't trigger"] as const;

const text = (key: string, label: string, aliases: string[], description: string): FieldDefinition => ({
  key,
  label,
  description,
  required: false,
  valueKind: 'string',
  group: 'meta',
  aliases,
  example: '',
});

export const MOMENT_FIELDS: readonly FieldDefinition[] = [
  {
    key: 'logged_at',
    label: 'Logged',
    description: 'When you logged it (a Notion date with time).',
    required: true,
    // Kept as the raw date-time so the timeline can show the time of day.
    valueKind: 'string',
    group: 'core',
    aliases: ['Logged', 'Logged at', 'Time', 'Date', 'When', 'Created'],
    example: '2026-12-08T10:05',
  },
  {
    key: 'moment_type',
    label: 'Type',
    description: 'Took, Avoided, Watching or Thought.',
    required: true,
    valueKind: 'string',
    group: 'core',
    aliases: ['Type', 'Moment type', 'Moment', 'Kind', 'Decision'],
    example: 'Avoided',
  },
  text('title', 'Title', ['Name', 'Title', 'Summary'], 'A short line shown on the timeline.'),
  text('currency_pair', 'Pair', ['Pair', 'Currency Pair', 'Instrument', 'Symbol', 'Market'], 'The market you were looking at.'),
  text('setup', 'Setup', ['Setup', 'Strategy', 'Pattern'], 'The setup, if there was one.'),
  {
    key: 'emotions',
    label: 'Emotions',
    description: 'The key emotions or thought patterns.',
    required: false,
    valueKind: 'string_list',
    group: 'meta',
    aliases: ['Emotions', 'Emotion', 'Key emotions', 'Thought pattern', 'Feelings'],
    example: 'Hesitant',
  },
  text('thoughts', 'Thoughts & feelings', ['Thoughts & Feelings', 'Thoughts and feelings', 'Thoughts', 'Notes'], 'What was going on.'),
  text('acting_on_it', 'Acting on it', ['Acting on it', 'What would acting on it look like?', 'Acting'], 'What would acting on it look like?'),
  text('profitable_response', 'Profitable response', ['Profitable response', 'How does the profitable version of you respond?', 'Profitable you'], 'How does the profitable version of you respond?'),
  text('outcome', 'Outcome', ['Outcome', 'Result', 'Verdict'], "For a skipped setup: Good skip, Missed or Didn't trigger."),
  text('trade', 'Trade', ['Trade', 'Linked trade', 'Trade taken', 'Trades'], 'The trade it became (a relation to your Trade Journal).'),
  text('updates', 'Updates', ['Updates', 'Timeline', 'Log', 'Follow-ups'], 'Timestamped updates added as the moment developed.'),
  {
    key: 'outcome_r',
    label: 'Outcome R',
    description: 'R it would have made or lost.',
    required: false,
    valueKind: 'number',
    group: 'meta',
    aliases: ['Outcome R', 'Would-be R', 'R'],
    example: '2',
  },
];

export interface Moment {
  /** `${kind}:${datasetId}:${recordId}`, so a sync updates rows logged here instead of duplicating them. */
  id: string;
  /** ISO date-time (or a bare date when the column has no time). */
  loggedAt: string;
  type: MomentType;
  title: string | null;
  pair: string | null;
  setup: string | null;
  emotions: string[];
  thoughts: string | null;
  actingOnIt: string | null;
  profitableResponse: string | null;
  outcome: string | null;
  outcomeR: number | null;
  /** One line per update: "10:32 — [Confident] Broke out, entering". */
  updates: string | null;
  /** Notion page id of the trade it became. */
  tradeId: string | null;
  source: { kind: SourceKind; datasetId: string; datasetName: string; recordId: string; recordUrl?: string };
}

/** Reads loose spellings ("avoid", "skipped", "took it") as one of the four types. */
export function momentType(v: unknown): MomentType {
  const s = String(v ?? '').toLowerCase();
  if (/avoid|skip|pass|let it go/.test(s)) return 'Avoided';
  if (/watch|wait|forming/.test(s)) return 'Watching';
  if (/took|take|taken|enter|trade/.test(s)) return 'Took';
  return 'Thought';
}

/** The local calendar day a moment belongs to (a bare date stays as it is). */
export const momentDay = (m: Pick<Moment, 'loggedAt'>) => (/^\d{4}-\d{2}-\d{2}$/.test(m.loggedAt) ? m.loggedAt : new Date(m.loggedAt).toLocaleDateString('en-CA'));

/** "10:05", or null when only a date was logged. */
export const momentTime = (m: Pick<Moment, 'loggedAt'>) =>
  /^\d{4}-\d{2}-\d{2}$/.test(m.loggedAt) ? null : new Date(m.loggedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** A day's moments, earliest first. */
export function momentsOn(moments: Moment[], day: string): Moment[] {
  return moments.filter((m) => momentDay(m) === day).sort((a, b) => Date.parse(a.loggedAt) - Date.parse(b.loggedAt));
}

/** The line shown on the timeline when no title was written. */
export const momentLabel = (m: Moment) => m.title || [m.pair, m.setup].filter(Boolean).join(' · ') || m.thoughts?.slice(0, 60) || m.type;

/** Local date-time with its UTC offset, e.g. 2026-12-08T10:05:00+00:00, so Notion keeps the trader's time. */
export function localIsoNow(now = new Date()): string {
  const pad = (n: number) => String(Math.abs(n)).padStart(2, '0');
  const off = -now.getTimezoneOffset();
  return `${now.toLocaleDateString('en-CA')}T${pad(now.getHours())}:${pad(now.getMinutes())}:00${off >= 0 ? '+' : '-'}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}

// ── Updates: a moment can develop (a watched setup forms, the feeling changes) ──

export interface MomentUpdate {
  time: string;
  emotions: string[];
  text: string;
}

const UPDATE_LINE = /^(\d{2}:\d{2}) — (?:\[([^\]]*)\] ?)?(.*)$/;

export function parseUpdates(text: string | null): MomentUpdate[] {
  return (text ?? '')
    .split('\n')
    .map((line) => UPDATE_LINE.exec(line.trim()))
    .filter((m): m is RegExpExecArray => !!m)
    .map(([, time, emotions, body]) => ({ time, emotions: emotions ? emotions.split(',').map((e) => e.trim()).filter(Boolean) : [], text: body.trim() }));
}

/** Adds one update line; newlines and brackets in the text are flattened so the line reads back the same. */
export function appendUpdate(existing: string | null, u: MomentUpdate): string {
  const tags = u.emotions.length ? `[${u.emotions.map((e) => e.replace(/[\[\],]/g, ' ').trim()).join(', ')}] ` : '';
  const line = `${u.time} — ${tags}${u.text.replace(/\s+/g, ' ').trim()}`.trim();
  return existing?.trim() ? `${existing.trim()}\n${line}` : line;
}

// ── Decisions: settling skipped and watched setups in the weekly review ──

export const settleable = (m: Pick<Moment, 'type'>) => m.type === 'Avoided' || m.type === 'Watching';

export interface DecisionSummary {
  total: number;
  settled: number;
  goodSkips: number;
  missed: number;
  noTrigger: number;
  /** R you'd have lost on good skips (entered as a positive number). */
  rKept: number;
  /** R the missed ones would have made. */
  rLeft: number;
}

export function decisionSummary(moments: Moment[]): DecisionSummary {
  const list = moments.filter(settleable);
  const by = (o: string) => list.filter((m) => m.outcome === o);
  const sumR = (xs: Moment[]) => Math.round(xs.reduce((a, m) => a + Math.abs(m.outcomeR ?? 0), 0) * 100) / 100;
  return {
    total: list.length,
    settled: list.filter((m) => m.outcome).length,
    goodSkips: by('Good skip').length,
    missed: by('Missed').length,
    noTrigger: by("Didn't trigger").length,
    rKept: sumR(by('Good skip')),
    rLeft: sumR(by('Missed')),
  };
}

// ── Insights: which feelings protect you and which cost you ──

/** A good skip with no R entered counts as a 1R loss avoided (a full stop-out). */
export const DEFAULT_SKIP_R = 1;
/** Fewer settled skips than this and a feeling gets no verdict. */
export const MIN_EMOTION_SAMPLE = 3;

export type EmotionVerdict = 'protecting' | 'holding_back' | 'mixed' | 'too_few';

export interface EmotionRow {
  emotion: string;
  goodSkips: number;
  missed: number;
  noTrigger: number;
  rKept: number;
  rLeft: number;
  verdict: EmotionVerdict;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** For every feeling tagged on settled skips: how often skipping was right, and the R it kept or left. */
export function emotionInsights(moments: Moment[]): EmotionRow[] {
  const by = new Map<string, Moment[]>();
  for (const m of moments) if (settleable(m) && m.outcome) for (const e of m.emotions) by.set(e, [...(by.get(e) ?? []), m]);
  return [...by.entries()]
    .map(([emotion, list]): EmotionRow => {
      const s = decisionSummary(list);
      const decided = s.goodSkips + s.missed;
      const share = decided ? s.goodSkips / decided : 0;
      return {
        emotion,
        goodSkips: s.goodSkips,
        missed: s.missed,
        noTrigger: s.noTrigger,
        rKept: s.rKept,
        rLeft: s.rLeft,
        verdict: decided < MIN_EMOTION_SAMPLE ? 'too_few' : share >= 0.65 ? 'protecting' : share <= 0.35 ? 'holding_back' : 'mixed',
      };
    })
    .sort((a, b) => b.goodSkips + b.missed - (a.goodSkips + a.missed) || a.emotion.localeCompare(b.emotion));
}

export const EMOTION_VERDICT: Record<EmotionVerdict, { label: string; tone: 'positive' | 'negative' | 'info' | '' }> = {
  protecting: { label: 'Protecting you', tone: 'positive' },
  holding_back: { label: 'Holding you back', tone: 'negative' },
  mixed: { label: 'Mixed', tone: 'info' },
  too_few: { label: `Needs ${MIN_EMOTION_SAMPLE}+ skips`, tone: '' },
};

/** The one sentence worth reading first: the feeling with the clearest verdict. */
export function emotionHeadline(rows: EmotionRow[]): string | null {
  const back = rows.filter((r) => r.verdict === 'holding_back').sort((a, b) => b.rLeft - a.rLeft || b.missed - a.missed)[0];
  if (back)
    return `When you felt ${back.emotion.toLowerCase()}, ${back.missed} of ${back.goodSkips + back.missed} skips would have worked${back.rLeft ? `: about ${back.rLeft}R left on the table` : ''}. Skipping on that feeling is costing you.`;
  const good = rows.filter((r) => r.verdict === 'protecting').sort((a, b) => b.goodSkips - a.goodSkips)[0];
  if (good) return `When you felt ${good.emotion.toLowerCase()}, ${good.goodSkips} of ${good.goodSkips + good.missed} skips were right. Trust that instinct.`;
  return null;
}

// ── "Old you": the version of you that took the setups you rightly skipped ──

export interface OldYouPoint {
  date: string;
  you: number;
  oldYou: number;
}

/**
 * Cumulative R by day for you, and for an old you who also took every good skip (each a loss).
 * `dayR` is your net R per day (e.g. from dailyStats); days with only a skip still get a point.
 */
export function oldYouEquity(dayR: Map<string, number>, moments: Moment[], start: string, end: string): { points: OldYouPoint[]; skips: number; kept: number } {
  const lost = new Map<string, number>();
  let skips = 0;
  for (const m of moments) {
    const day = momentDay(m);
    if (m.outcome !== 'Good skip' || day < start || day > end) continue;
    skips++;
    lost.set(day, (lost.get(day) ?? 0) + Math.abs(m.outcomeR ?? DEFAULT_SKIP_R));
  }
  let you = 0;
  let old = 0;
  const days = [...new Set([...[...dayR.keys()].filter((d) => d >= start && d <= end), ...lost.keys()])].sort();
  const points = days.map((date) => {
    you = r2(you + (dayR.get(date) ?? 0));
    old = r2(old + (dayR.get(date) ?? 0) - (lost.get(date) ?? 0));
    return { date, you, oldYou: old };
  });
  return { points, skips, kept: r2(you - old) };
}

/** The point of the chart in one line: trades rightly avoided, not R. */
export const oldYouLine = (skips: number) =>
  `You avoided ${skips} trade${skips === 1 ? '' : 's'} you should have avoided. Old you took ${skips === 1 ? 'it' : 'them'}.`;

const pageKey = (id: string) => id.replace(/-/g, '').toLowerCase();

/** The trade a Moment became, matched by Notion page id. */
export function momentTrade<T extends { source: { recordId: string } }>(m: Pick<Moment, 'tradeId'>, trades: T[]): T | undefined {
  const ids = (m.tradeId ?? '').split(',').map(pageKey).filter(Boolean);
  return ids.length ? trades.find((t) => ids.includes(pageKey(t.source.recordId))) : undefined;
}

/** The Moment a trade came from, if any. */
export const tradeMoment = (recordId: string, moments: Moment[]) => moments.find((m) => (m.tradeId ?? '').split(',').map(pageKey).includes(pageKey(recordId)));

/** How often each feeling was tagged on each Moment type (start feelings and later updates), most common first. */
export function feelingsByType(moments: Moment[]): { type: MomentType; total: number; feelings: { emotion: string; count: number }[] }[] {
  return MOMENT_TYPES.map((type) => {
    const counts = new Map<string, number>();
    for (const m of moments) if (m.type === type) for (const e of m.emotions) counts.set(e, (counts.get(e) ?? 0) + 1);
    const feelings = [...counts].map(([emotion, count]) => ({ emotion, count })).sort((a, b) => b.count - a.count || a.emotion.localeCompare(b.emotion));
    return { type, total: moments.filter((m) => m.type === type).length, feelings };
  }).filter((r) => r.feelings.length > 0);
}
