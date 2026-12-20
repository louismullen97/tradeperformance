import { describe, expect, it } from 'vitest';
import { docLessons, pageTopics } from '../pages/pages';

describe('lesson blocks', () => {
  it('finds "Lesson:" lines anywhere in a page, with their nested body', () => {
    const doc = [
      { id: 'a', type: 'paragraph', content: [{ type: 'text', text: 'GBP AUD notes' }] },
      { id: 'b', type: 'paragraph', content: [{ type: 'text', text: 'Lesson: ', styles: { bold: true } }, { type: 'text', text: 'Wait for the 3rd leg' }], children: [{ id: 'c', type: 'paragraph', content: 'Mark waited a day' }, { id: 'd', type: 'image', props: { url: 'x' } }] },
      { id: 'e', type: 'paragraph', content: 'x', children: [{ id: 'f', type: 'paragraph', content: 'lesson - positioning' }] },
    ];
    expect(docLessons(doc).map((l) => [l.id, l.title, l.body.length, l.text])).toEqual([
      ['b', 'Wait for the 3rd leg', 2, 'Mark waited a day'],
      ['f', 'positioning', 0, ''],
    ]);
    expect(docLessons([{ content: 'Lessons learned today' }])).toEqual([]);
    expect(pageTopics({ props: { topics: ['3 Touch'] } })).toEqual(['3 Touch']);
  });
});
