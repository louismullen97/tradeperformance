import type { FieldDefinition } from '../fields/types';
import type { SourceKind } from '../source/types';
import { tradeStatus } from '../trades/status';
import type { StandardTrade } from '../trades/types';

/**
 * Lessons: what your trades (and webinars) teach you, one row each in a Lessons database.
 * A lesson grows from a Note (an idea, e.g. from a webinar) to a Draft (being proved by examples)
 * to a Rule (part of your plan). Trades link to a lesson by name, through a "Lessons" tag column.
 */
export const LESSON_STAGES = ['Note', 'Draft', 'Rule'] as const;
export type LessonStage = (typeof LESSON_STAGES)[number];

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

export const LESSON_FIELDS: readonly FieldDefinition[] = [
  {
    key: 'title',
    label: 'Lesson',
    description: 'The lesson in a few words. Trades are linked to it by this name.',
    required: true,
    valueKind: 'string',
    group: 'core',
    aliases: ['Name', 'Title', 'Lesson'],
    example: "Don't take two touches into the London open",
  },
  text('stage', 'Stage', ['Stage', 'Status'], 'Note, Draft or Rule.'),
  text('setup', 'Setup', ['Setup', 'Setup Type', 'Strategy'], 'The setup it applies to, if one.'),
  text('rule', 'Rule', ['Rule', 'The rule'], 'The lesson as one rule you can follow.'),
  text('from', 'Source', ['Source', 'From', 'Webinar'], 'Where it came from, e.g. a webinar.'),
  text('link', 'Link', ['Link', 'URL'], 'A link to the source.'),
  text('notes', 'Notes', ['Notes', 'Thoughts'], 'Free notes.'),
];

export interface Lesson {
  /** `${kind}:${datasetId}:${recordId}`, so a sync updates lessons made here instead of duplicating them. */
  id: string;
  title: string;
  stage: LessonStage;
  setup: string | null;
  rule: string | null;
  from: string | null;
  link: string | null;
  notes: string | null;
  /** The notes as a page body (BlockNote), for lessons saved in Tradelens. */
  doc?: unknown[];
  /** The Notion lesson this one was moved from: it keeps its photos there, and is hidden from lists. */
  movedFrom?: { id: string; source: Lesson['source'] };
  /** The Lab page (webinar, recap...) it was captured from. */
  pageId?: string | null;
  source: { kind: SourceKind; datasetId: string; datasetName: string; recordId: string; recordUrl?: string };
}

/** Reads loose spellings ("rule ✓", "Idea", "In progress") as a stage. */
export function lessonStage(v: unknown): LessonStage {
  const s = String(v ?? '').toLowerCase();
  return /rule|adopt|done/.test(s) ? 'Rule' : /note|idea|study/.test(s) ? 'Note' : 'Draft';
}

const key = (s: string) => s.trim().toLowerCase();

/** The lessons a trade is tagged with (its "Lessons" column). */
export function lessonsOf(t: StandardTrade): string[] {
  const v = t.optional.lessons;
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && !!x.trim());
  return typeof v === 'string' && v.trim() ? v.split(/\s*,\s*/) : [];
}

export const hasLesson = (t: StandardTrade, title: string) => lessonsOf(t).some((n) => key(n) === key(title));

export interface LessonGroup {
  label: 'Taken' | 'Missed' | 'Backtests';
  trades: StandardTrade[];
  r: number;
}

/** A lesson's examples from the journal, missed trades and backtests, with the R each group made (or would have). */
export function lessonExamples(title: string, trades: StandardTrade[]): { trades: StandardTrade[]; groups: LessonGroup[]; r: number } {
  const ex = trades.filter((t) => hasLesson(t, title) && tradeStatus(t) !== 'open').sort((a, b) => b.trade_date.localeCompare(a.trade_date));
  const round = (n: number) => Math.round(n * 100) / 100;
  const group = (label: LessonGroup['label'], pick: (t: StandardTrade) => boolean): LessonGroup => {
    const list = ex.filter(pick);
    return { label, trades: list, r: round(list.reduce((a, t) => a + (Number.isFinite(t.result_r) ? t.result_r : 0), 0)) };
  };
  const groups = [group('Taken', (t) => tradeStatus(t) === 'taken'), group('Missed', (t) => tradeStatus(t) === 'missed'), group('Backtests', (t) => tradeStatus(t) === 'backtest')];
  return { trades: ex, groups, r: round(groups.reduce((a, g) => a + g.r, 0)) };
}

/** Examples needed before a draft is offered as a rule. */
export const RULE_AT = 5;
