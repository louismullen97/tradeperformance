import { describe, expect, it } from 'vitest';
import { ARCHIVE, addCollection, topicHomes, topicsFor, moveCollection, moveItem, placeOf, removeCollection, seedShelf, withParts } from '../lessons/collections';

describe('knowledge collections', () => {
  it('seeds from page types, moves, orders and removes', () => {
    let s = seedShelf([{ id: 'a', type: 'Webinar' }, { id: 'b', type: 'webinar ' }, { id: 'c', type: null }]);
    expect(s.collections.map((c) => [c.name, c.items])).toEqual([['Webinar', ['page:a', 'page:b']]]);
    const web = s.collections[0].id;
    const part = addCollection(s, 'Part 1', web);
    s = part.shelf;
    // A part of a part still hangs off the top collection.
    s = addCollection(s, 'Part 2', part.id).shelf;
    expect(s.collections.filter((c) => c.parent === web)).toHaveLength(2);
    expect(withParts(s, web)).toHaveLength(3);
    s = moveItem(s, 'page:b', web, 'page:a');
    expect(s.collections[0].items).toEqual(['page:b', 'page:a']);
    s = moveItem(s, 'page:a', part.id);
    expect(placeOf(s, 'page:a')).toBe(part.id);
    expect(s.collections[0].items).toEqual(['page:b']);
    s = moveItem(s, 'page:a', null);
    expect(placeOf(s, 'page:a')).toBeNull();
    // Reorder: only among siblings.
    const psych = addCollection(s, 'Psychology');
    s = moveCollection(psych.shelf, psych.id, web);
    expect(s.collections.filter((c) => !c.parent).map((c) => c.name)).toEqual(['Psychology', 'Webinar']);
    expect(moveCollection(s, psych.id, part.id)).toBe(s);
    expect(moveCollection(s, psych.id, null).collections.filter((c) => !c.parent).map((c) => c.name)).toEqual(['Webinar', 'Psychology']);
    // An empty collection just goes; one that holds things sends them to the Archive, parts included.
    s = removeCollection(s, psych.id);
    s = moveItem(s, 'clip:x', part.id);
    s = removeCollection(s, web);
    expect(s.collections).toEqual([{ id: ARCHIVE, name: 'Archive', items: ['page:b', 'clip:x'] }]);
    expect(removeCollection(s, ARCHIVE)).toBe(s);
    // Filing an archived item takes it out of the Archive.
    expect(moveItem(s, 'clip:x', null).collections[0].items).toEqual(['page:b']);
  });
});

describe('topic homes', () => {
  it('keeps each category to its own topics', () => {
    const s = {
      collections: [
        { id: 'ta', name: 'Technical analysis', items: ['page:a', 'page:b'] },
        { id: 'ta-p', name: 'Structure', parent: 'ta', items: ['clip:c'] },
        { id: 'psy', name: 'Psychology', items: ['page:d'] },
        { id: ARCHIVE, name: 'Archive', items: ['page:z'] },
      ],
      opened: [],
    };
    const homes = topicHomes(
      s,
      [
        { key: 'page:a', topics: ['Low tests'] },
        { key: 'clip:c', topics: ['low-tests', 'FOMO'] },
        { key: 'page:d', topics: ['FOMO', 'fomo'] },
        { key: 'page:z', topics: ['Old'] },
      ],
      { patience: 'psy' },
    );
    expect(homes.get('lowtests')).toBe('ta');
    expect(homes.get('fomo')).toBe('psy');
    expect(homes.has('old')).toBe(false);
    const all = ['Low tests', 'FOMO', 'Patience', 'Brand new'];
    expect(topicsFor(s, 'page:b', all, homes)).toEqual(['Low tests', 'Brand new']);
    expect(topicsFor(s, 'page:d', all, homes)).toEqual(['FOMO', 'Patience', 'Brand new']);
    expect(topicsFor(s, 'page:loose', all, homes)).toEqual(all);
  });
});
