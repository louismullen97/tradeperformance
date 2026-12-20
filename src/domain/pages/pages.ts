import type { Lesson, LessonStage } from '../lessons/lessons';

/**
 * Lab pages and Tradelens lessons: one row each in the `pages` table, with a BlockNote body (`doc`).
 * A page has a type you name (Webinar, Trade recap, ...); a lesson keeps its fields in `props`.
 */
export interface PageRow {
  id: string;
  kind: 'page' | 'lesson' | 'body';
  title: string;
  /** The page's type, e.g. "Webinar"; your own words, separate from trade tags. */
  type: string | null;
  /** YYYY-MM-DD */
  day: string;
  doc: unknown[];
  /** Plain text of doc, for search and for places that show notes as text. */
  text: string;
  props: Record<string, unknown>;
  /** The server's version; null until it has been saved there. */
  version: number | null;
  updated_at: string;
  deleted_at?: string | null;
}

/** Lessons saved in Tradelens use this dataset, next to the Notion ones. */
export const PAGES_DATASET = 'tradelens';

/** The plain text of a BlockNote document: one line per block, nested blocks included. */
export function docText(doc: unknown): string {
  const lines: string[] = [];
  const inline = (c: unknown): string =>
    typeof c === 'string' ? c : Array.isArray(c) ? c.map(inline).join('') : c && typeof c === 'object' ? ('text' in c ? String((c as { text: unknown }).text) : inline((c as { content?: unknown }).content)) : '';
  const walk = (blocks: unknown) => {
    if (!Array.isArray(blocks)) return;
    for (const b of blocks) {
      if (!b || typeof b !== 'object') continue;
      const { content, children, props } = b as { content?: unknown; children?: unknown; props?: { caption?: unknown } };
      const rows = (content as { rows?: { cells: unknown[] }[] } | undefined)?.rows;
      const line = rows ? rows.map((r) => r.cells.map(inline).join(' ')).join(' ') : inline(content) || (typeof props?.caption === 'string' ? props.caption : '');
      if (line.trim()) lines.push(line.trim());
      walk(children);
    }
  };
  walk(doc);
  return lines.join('\n');
}

/** A starting body from older plain-text notes, one paragraph per line. */
export const textDoc = (text: string | null | undefined): unknown[] => (text ?? '').split('\n').filter((l) => l.trim()).map((l) => ({ type: 'paragraph', content: l }));

export interface PageType {
  name: string;
  count: number;
  /** The newest page's day. */
  latest: string;
}

const typeKey = (s: string) => s.trim().toLowerCase();

/** One panel per type, the most recently used first; pages without a type are grouped as "Other". */
export function pageTypes(pages: PageRow[]): PageType[] {
  const by = new Map<string, PageType>();
  for (const p of pages) {
    const name = p.type?.trim() || 'Other';
    const k = typeKey(name);
    const t = by.get(k) ?? { name, count: 0, latest: '' };
    t.count++;
    if (p.day > t.latest) t.latest = p.day;
    by.set(k, t);
  }
  return [...by.values()].sort((a, b) => b.latest.localeCompare(a.latest) || a.name.localeCompare(b.name));
}

export const isType = (p: PageRow, name: string) => typeKey(p.type?.trim() || 'Other') === typeKey(name);

/** Pages matching every word of a search, in the title, type or body. */
export function searchPages(pages: PageRow[], q: string): PageRow[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return pages;
  return pages.filter((p) => {
    const hay = `${p.title}\n${p.type ?? ''}\n${p.text}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** A Tradelens lesson as the Lab and the Journal see it. */
export function rowToLesson(r: PageRow): Lesson {
  const p = r.props as { stage?: LessonStage; setup?: string | null; rule?: string | null; from?: string | null; link?: string | null; movedFrom?: Lesson['movedFrom']; pageId?: string | null };
  return {
    id: `csv:${PAGES_DATASET}:${r.id}`,
    title: r.title,
    stage: p.stage ?? 'Draft',
    setup: p.setup ?? null,
    rule: p.rule ?? null,
    from: p.from ?? null,
    link: p.link ?? null,
    notes: r.text || null,
    doc: r.doc,
    movedFrom: p.movedFrom,
    pageId: p.pageId ?? null,
    source: { kind: 'csv', datasetId: PAGES_DATASET, datasetName: 'Tradelens', recordId: r.id },
  };
}

/**
 * Notion lessons that were moved into Tradelens are hidden, so each lesson shows once.
 * shortcut: the Notion page stays in Notion (not deleted); delete it there by hand if you want it gone.
 */
export function visibleLessons(lessons: Lesson[]): Lesson[] {
  const moved = new Set(lessons.map((l) => l.movedFrom?.id).filter(Boolean));
  return lessons.filter((l) => !moved.has(l.id));
}

/** How a page is named in a list or a link: "Webinar · 10 Dec 2026 · London open". */
export const pageLabel = (p: PageRow, fmt: (day: string) => string) => [p.type || 'Page', fmt(p.day), p.title].filter(Boolean).join(' · ');

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/**
 * The formatted notes kept for a record, if they still match the text saved on it; otherwise (edited in
 * Notion since, or never formatted) that text as plain paragraphs, so nothing written elsewhere is lost.
 */
export const bodyFor = (row: PageRow | undefined, text: string | null | undefined): unknown[] => (row && norm(row.text) === norm(text) ? row.doc : textDoc(text));

export interface LessonBlock {
  id: string;
  title: string;
  /** The lesson's contents (the blocks nested under its "Lesson:" line): text, photos, clips. */
  body: unknown[];
  text: string;
}

const inlineText = (c: unknown): string => docText([{ content: c }]);
const LESSON_LINE = /^\s*lesson\b\s*[:\-–]?\s*/i;

/** Lessons written inside a page with /lesson: a "Lesson: title" line, with what's nested under it as its body. */
export function docLessons(doc: unknown): LessonBlock[] {
  const out: LessonBlock[] = [];
  const walk = (blocks: unknown) => {
    if (!Array.isArray(blocks)) return;
    for (const b of blocks as { id?: string; content?: unknown; children?: unknown[] }[]) {
      const line = inlineText(b?.content);
      if (LESSON_LINE.test(line)) {
        const body = b.children ?? [];
        out.push({ id: String(b.id ?? out.length), title: line.replace(LESSON_LINE, '').trim() || 'Lesson', body, text: docText(body) });
      } else walk(b?.children);
    }
  };
  walk(doc);
  return out;
}

/** Topics on a page: as many as fit, so a lesson can sit under 3 Touch and Positioning at once. */
export const pageTopics = (p: Pick<PageRow, 'props'>): string[] => (Array.isArray(p.props.topics) ? (p.props.topics as string[]) : []);

/** Every topic in Knowledge (pages' topics and clips' tags, one spelling each, most used first) and the latest used. */
export function knowledgeTopics(pages: Pick<PageRow, 'props' | 'updated_at'>[], clips: { tags: string[]; updated_at: string }[]): { topics: string[]; recentTopics: string[] } {
  const items = [...pages.map((p) => ({ tags: pageTopics(p), at: p.updated_at })), ...clips.map((c) => ({ tags: c.tags, at: c.updated_at }))];
  const key = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const count = new Map<string, { name: string; n: number }>();
  for (const i of items) for (const t of i.tags) {
    const k = key(t);
    if (k) count.set(k, { name: count.get(k)?.name ?? t, n: (count.get(k)?.n ?? 0) + 1 });
  }
  const recent: string[] = [];
  for (const i of [...items].sort((a, b) => b.at.localeCompare(a.at))) for (const t of i.tags) if (!recent.some((r) => key(r) === key(t))) recent.push(count.get(key(t))?.name ?? t);
  return { topics: [...count.values()].sort((a, b) => b.n - a.n).map((c) => c.name), recentTopics: recent.slice(0, 6) };
}
