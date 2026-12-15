import { describe, expect, it } from 'vitest';
import { docImageUrls } from './ForecastDialog';

describe('charts pasted into forecast notes', () => {
  it('are found anywhere in the notes, nested blocks included', () => {
    const doc = [
      { type: 'paragraph', content: [] },
      { type: 'image', props: { url: 'data:image/png;base64,AAA' } },
      { type: 'bulletListItem', children: [{ type: 'image', props: { url: '/api/db/images/x.png' } }] },
      { type: 'image', props: { url: '' } },
    ];
    expect(docImageUrls(doc)).toEqual(['data:image/png;base64,AAA', '/api/db/images/x.png']);
  });
});
