import type { Clip } from '../clips/clips';

/**
 * A page's clips sit beside its text, not in it: publishing adds each uploaded one as a video at the end,
 * so visitors see them too. A clip already placed in the text (typed "/" → Clip) isn't added twice.
 */
export function withClips(doc: unknown[], clips: Pick<Clip, 'title' | 'note' | 'media_id'>[], urlOf: (id: string) => string): unknown[] {
  const text = JSON.stringify(doc);
  const extra = clips
    .filter((c) => c.media_id && !text.includes(c.media_id))
    .map((c) => ({ type: 'video', props: { url: urlOf(c.media_id!), name: c.title || 'Clip', caption: [c.title, c.note].filter(Boolean).join(' · ') } }));
  return extra.length ? [...doc, { type: 'heading', props: { level: 3 }, content: [{ type: 'text', text: 'Clips', styles: {} }] }, ...extra] : doc;
}
