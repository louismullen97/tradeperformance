import { describe, expect, it } from 'vitest';
import { toTradeImage, tradeImages } from '../trades/images';
import { pageImages } from '../../../server/notion/images';
import type { NotionClient } from '../../../server/notion/client';

describe('trade images', () => {
  it('maps TradingView snapshots to their PNG and keeps only image links', () => {
    expect(toTradeImage('https://www.tradingview.com/x/AbC123/')?.url).toBe('https://s3.tradingview.com/snapshots/a/AbC123.png');
    expect(toTradeImage('https://files.example.com/chart.PNG?X-Amz=1')?.url).toBe('https://files.example.com/chart.PNG?X-Amz=1');
    expect(toTradeImage('https://files.example.com/upload', 'chart.jpg')).not.toBeNull();
    expect(toTradeImage('https://example.com/notes.pdf')).toBeNull();
    expect(toTradeImage('not a link')).toBeNull();
    expect(tradeImages([{ url: 'https://a.com/x.png?sig=1' }, { url: 'https://a.com/x.png?sig=2' }])).toHaveLength(1);
  });

  it('reads files, URL and text columns and body images from a page', async () => {
    const client = {
      request: async (_m: string, path: string) =>
        path.startsWith('/pages/')
          ? {
              properties: {
                Shots: { type: 'files', files: [{ type: 'file', name: 'entry.png', file: { url: 'https://s3.notion/entry.png?sig' } }] },
                Chart: { type: 'url', url: 'https://www.tradingview.com/x/Zz9/' },
                Notes: { type: 'rich_text', rich_text: [{ plain_text: 'see https://i.imgur.com/a.jpg' }] },
              },
            }
          : { results: [{ type: 'image', image: { type: 'external', external: { url: 'https://cdn.x/body.webp' }, caption: [] } }, { type: 'paragraph', paragraph: { rich_text: [] } }] },
    } as unknown as NotionClient;
    expect((await pageImages(client, 'p')).map((i) => i.url)).toEqual(['https://s3.notion/entry.png?sig', 'https://s3.tradingview.com/snapshots/z/Zz9.png', 'https://i.imgur.com/a.jpg', 'https://cdn.x/body.webp']);
  });
});

describe("photos in the account's image store", () => {
  it('shows its own addresses, and nothing else that only looks like one', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(toTradeImage(`/api/db/images/${id}`)).toEqual({ url: `/api/db/images/${id}`, name: undefined });
    expect(toTradeImage('/api/db/images/../export')).toBeNull();
    expect(toTradeImage('javascript:alert(1)')).toBeNull();
  });
});
