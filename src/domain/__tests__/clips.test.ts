import { describe, expect, it } from 'vitest';
import { clipFrom, clipTagOptions, existingTag, findTags, clipsForSetup, pickMime, relatedClips, tagCounts, type Clip } from '../clips/clips';
import type { StandardTrade } from '../trades/types';

const clip = (id: string, tags: string[], day = '2026-12-10'): Clip => clipFrom({ id, tags: JSON.stringify(tags), day, version: 1, updated_at: '' });
const trade = (setup: string, optional: Record<string, unknown>) => ({ setup, optional }) as unknown as StandardTrade;

describe('clips', () => {
  it('ranks setup matches above mistakes above other tags, and leaves out the rest', () => {
    const clips = [clip('tag', ['Patient']), clip('mistake', ['FOMO']), clip('setup', ['2 touch']), clip('none', ['Risk'])];
    const t = trade('2 Touch', { behaviour_tags: ['FOMO'], positive_tags: ['Patient'] });
    expect(relatedClips(t, clips).map((c) => c.id)).toEqual(['setup', 'mistake', 'tag']);
    expect(relatedClips(trade('V-Shape', {}), clips)).toEqual([]);
  });

  it('finds clips for a setup and counts tags', () => {
    const clips = [clip('a', ['2 Touch', 'FOMO'], '2026-12-01'), clip('b', ['2 touch'], '2026-12-05'), clip('c', ['FOMO'])];
    expect(clipsForSetup('2 Touch', clips).map((c) => c.id)).toEqual(['b', 'a']);
    expect(tagCounts(clips)[0]).toEqual({ tag: 'FOMO', count: 2 });
  });

  it('offers clip tags first, then setups, then trade tags, without duplicates', () => {
    const opts = clipTagOptions([trade('2 Touch', { behaviour_tags: ['FOMO', 'FOMO'] }), trade('2 touch', {})], [clip('a', ['Liquidity'])]);
    expect(opts).toEqual(['Liquidity', '2 Touch', 'FOMO']);
  });

  it('reads a database row safely', () => {
    const c = clipFrom({ id: 'x', tags: 'not json', source: '{"label":"Webinar"}', props: '{"trim":[5,65]}', day: '2026-12-01', duration: '42', version: 2, updated_at: 'u' });
    expect(c.tags).toEqual([]);
    expect(c.source.label).toBe('Webinar');
    expect(c.props.trim).toEqual([5, 65]);
    expect(c.duration).toBe(42);
  });

  it('records MP4 where it can, else WebM', () => {
    expect(pickMime((t) => t.startsWith('video/mp4'))).toBe('video/mp4;codecs=avc1.42E01E,mp4a.40.2');
    expect(pickMime((t) => t === 'video/webm')).toBe('video/webm');
    expect(pickMime(() => false)).toBe('');
  });
});

describe('tag search', () => {
  const opts = ['Weak Entry Candle', '3 Touch', 'Positioned Well', 'Structural Flip', 'Entry trigger'];
  it('finds the same tag however it is typed, and near misspellings', () => {
    expect(findTags('weak entry', opts)[0]).toBe('Weak Entry Candle');
    expect(findTags('3touch', opts)).toEqual(['3 Touch']);
    expect(findTags('weak entry candel', opts)).toEqual(['Weak Entry Candle']);
    expect(findTags('entry', opts)).toEqual(['Entry trigger', 'Weak Entry Candle']);
    expect(existingTag('weak-entry candle', opts)).toBe('Weak Entry Candle');
    expect(findTags('zzz', opts)).toEqual([]);
  });
});
