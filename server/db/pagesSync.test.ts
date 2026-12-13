import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { handleDbApi } from './handler';
import { syncSql } from './sql';
import { PageStore } from '../../src/sources/http/pages';
import { bodyFor, docText, rowToLesson, textDoc, visibleLessons } from '../../src/domain/pages/pages';
import { saveLesson } from '../../src/features/lab/saveLesson';

const memory = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 };
};

/** Two browsers talking to one database through the real API. */
function devices(db = true) {
  const sql = syncSql(new DatabaseSync(':memory:'));
  const http = (async (url: string, init?: RequestInit) => {
    const path = url.replace('/api/db', '');
    return handleDbApi(new Request(`http://x${url}`, init), path.split('?')[0], db ? sql : undefined, undefined);
  }) as typeof fetch;
  return [new PageStore(true, memory(), http), new PageStore(true, memory(), http)];
}

const page = (id: string, text: string) => ({ id, kind: 'page' as const, title: 'Webinar notes', type: 'Webinar', day: '2026-12-10', doc: [{ type: 'paragraph', content: text }], text, props: {} });

describe('PageStore', () => {
  it('saves a page on one device and shows it on the other, edits and deletes included', async () => {
    const [a, b] = devices();
    a.save(page('p1', 'First'));
    await a.push();
    await b.pull();
    expect(b.get('p1')?.text).toBe('First');

    // Edited on b without having seen a's later edit: the newest save wins instead of failing.
    a.save(page('p1', 'Second'));
    await a.push();
    b.save(page('p1', 'Third'));
    await b.push();
    await a.pull();
    expect(a.get('p1')?.text).toBe('Third');

    b.remove('p1');
    await b.push();
    await a.pull();
    expect(a.list('page')).toEqual([]);
    expect(a.state).toBe('saved');
  });

  it('saves a lesson captured in a page, linked to it, and shows it on the other device', async () => {
    const [a, b] = devices();
    a.save(page('p1', 'Webinar'));
    const l = saveLesson({ title: 'Wait for the break', stage: 'Note', setup: null, rule: null, from: 'Webinar', link: null, notes: 'Said twice', pageId: 'p1' }, null, { pages: a });
    await a.push();
    await b.pull();
    expect(b.list('lesson').map(rowToLesson)).toMatchObject([{ id: l.id, title: 'Wait for the break', stage: 'Note', pageId: 'p1', notes: 'Said twice' }]);
  });

  it('keeps pages on the device when the site has no database', async () => {
    const [a] = devices(false);
    a.save(page('p1', 'Kept'));
    await a.push();
    expect(a.state).toBe('device');
    expect(a.get('p1')?.text).toBe('Kept');
  });

  it('reads a body as text and lists a moved Notion lesson once', () => {
    expect(docText([{ type: 'heading', content: [{ type: 'text', text: 'Entry' }] }, { type: 'image', props: { caption: 'H1 chart' } }, { type: 'paragraph', content: '', children: [{ type: 'bulletListItem', content: 'Wait' }] }])).toBe('Entry\nH1 chart\nWait');
    const notion = { id: 'notion:ds:p1', title: 'Wait', stage: 'Draft' as const, setup: null, rule: null, from: null, link: null, notes: null, source: { kind: 'notion' as const, datasetId: 'ds', datasetName: 'Lessons', recordId: 'p1' } };
    const moved = rowToLesson({ ...page('x', 'Wait'), kind: 'lesson', props: { stage: 'Rule', movedFrom: { id: notion.id, source: notion.source } }, version: 1, updated_at: '' });
    expect(visibleLessons([notion, moved]).map((l) => [l.id, l.stage])).toEqual([['csv:tradelens:x', 'Rule']]);
  });
});

describe('bodyFor', () => {
  it('keeps the formatting while the record has the same text, and falls back to the text once it was changed elsewhere', () => {
    const doc = [{ type: 'paragraph', content: [{ type: 'text', text: 'Waited for ', styles: {} }, { type: 'text', text: 'the retest', styles: { bold: true } }] }];
    const row = { id: 'trade:1', kind: 'body' as const, title: '', type: 'trade', day: '2027-01-04', doc, text: 'Waited for the retest', props: {}, version: 1, updated_at: '' };
    expect(bodyFor(row, 'Waited for  the retest\n')).toBe(doc);
    expect(bodyFor(row, 'Edited in Notion')).toEqual(textDoc('Edited in Notion'));
    expect(bodyFor(undefined, 'Plain')).toEqual(textDoc('Plain'));
  });
});
