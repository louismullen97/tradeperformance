import { tradeImages, type TradeImage } from '../../src/domain/trades/images';
import type { NotionClient } from './client';

type FileRef = { type: 'file'; file: { url: string } } | { type: 'external'; external: { url: string } };
export const urlOf = (f: FileRef) => (f.type === 'file' ? f.file.url : f.external.url);
const text = (rich: { plain_text?: string; href?: string | null }[] = []) => rich.flatMap((r) => [r.href, ...(r.plain_text?.match(/https?:\/\/\S+/g) ?? [])]).filter((u): u is string => !!u);

/**
 * A trade page's screenshots, with fresh links (Notion's file links expire after an hour):
 * files and URL columns, links in text columns, and images, bookmarks and links in the page body.
 */
export async function pageImages(client: NotionClient, pageId: string): Promise<TradeImage[]> {
  const page = await client.request<{ properties: Record<string, { type: string; files?: (FileRef & { name?: string })[]; url?: string | null; rich_text?: { plain_text?: string; href?: string | null }[] }> }>('GET', `/pages/${pageId}`);
  const links: { url: string; name?: string }[] = [];
  for (const p of Object.values(page.properties)) {
    if (p.type === 'files') for (const f of p.files ?? []) links.push({ url: urlOf(f), name: f.name });
    if (p.type === 'url' && p.url) links.push({ url: p.url });
    if (p.type === 'rich_text') for (const url of text(p.rich_text)) links.push({ url });
  }
  // shortcut: top-level blocks only (first 100); images inside toggles or columns are missed — read children recursively if that's how screenshots are kept.
  const body = await client.request<{ results: Record<string, unknown>[] }>('GET', `/blocks/${pageId}/children`, undefined, { page_size: ['100'] });
  for (const b of body.results) {
    const type = b.type as string;
    const block = b[type] as { caption?: { plain_text?: string }[]; url?: string; rich_text?: { plain_text?: string; href?: string | null }[] } & Partial<FileRef>;
    if (type === 'image' && block.type) links.push({ url: urlOf(block as FileRef), name: block.caption?.map((c) => c.plain_text).join('') || undefined });
    else if ((type === 'bookmark' || type === 'embed' || type === 'link_preview') && block.url) links.push({ url: block.url });
    else if (block.rich_text) for (const url of text(block.rich_text)) links.push({ url });
  }
  return tradeImages(links);
}
