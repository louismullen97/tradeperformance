/** A trade screenshot ready to show: an image URL and where it came from. */
export interface TradeImage {
  url: string;
  /** Link to open when the image is clicked through (e.g. the TradingView snapshot page). */
  link?: string;
  name?: string;
}

const IMAGE_PATH = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
const TRADINGVIEW = /^https?:\/\/(?:[a-z]+\.)?tradingview\.com\/x\/([A-Za-z0-9]+)\/?/;

/**
 * Turns a screenshot link into something an <img> can show, or null when it isn't an image.
 * TradingView snapshot pages (tradingview.com/x/ID/) map to their PNG.
 */
export function toTradeImage(url: string, name?: string): TradeImage | null {
  // Photos saved in the account's own image store.
  if (/^\/api\/db\/images\/[0-9a-f-]{36}$/.test(url)) return { url, name };
  const tv = TRADINGVIEW.exec(url);
  if (tv) return { url: `https://s3.tradingview.com/snapshots/${tv[1][0].toLowerCase()}/${tv[1]}.png`, link: url, name };
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return null;
    return IMAGE_PATH.test(u.pathname) || IMAGE_PATH.test(name ?? '') ? { url, link: url, name } : null;
  } catch {
    return null;
  }
}

/** Images from a list of links, without repeats. */
export function tradeImages(links: { url: string; name?: string }[]): TradeImage[] {
  const seen = new Set<string>();
  return links.flatMap((l) => {
    const img = toTradeImage(l.url, l.name);
    if (!img || seen.has(img.url.split('?')[0])) return [];
    seen.add(img.url.split('?')[0]);
    return [img];
  });
}
