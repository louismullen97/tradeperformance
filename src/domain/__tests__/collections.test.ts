import { describe, expect, it } from 'vitest';
import { addCollection, moveCollection, moveItem, placeOf, removeCollection, seedShelf, withParts } from '../lessons/collections';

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
    s = removeCollection(s, psych.id);
    s = removeCollection(s, web);
    expect(s.collections).toEqual([]);
  });
});
