import { describe, expect, it } from 'vitest';
import { withClips } from './publishClips';

const url = (id: string) => `/api/db/images/${id}`;
const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';

describe('withClips', () => {
  it("adds the page's uploaded clips as videos once, skipping ones already in the text or not uploaded", () => {
    const doc = [{ type: 'video', props: { url: url(A) } }];
    const out = withClips(doc, [{ title: 'A', note: '', media_id: A }, { title: 'Retest', note: 'wait for it', media_id: B }, { title: 'Local', note: '', media_id: null }], url);
    expect(out).toHaveLength(3);
    expect(out[2]).toEqual({ type: 'video', props: { url: url(B), name: 'Retest', caption: 'Retest · wait for it' } });
  });
  it('leaves a page without clips as it is', () => {
    const doc = [{ type: 'paragraph' }];
    expect(withClips(doc, [], url)).toBe(doc);
  });
});
