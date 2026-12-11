import { DIMENSIONS } from '../analytics/dimensions';

/** Journal filters that can travel in a link: #/journal?setup=3%20Touch&from=2026-11-01&review=pending */
export interface JournalQuery {
  /** Dimension key → value (setup, currency_pair, trading_session, account, weekday, …). */
  dims: Record<string, string>;
  from?: string;
  to?: string;
  /** Each of these, and each dimension, can hold several choices joined with "|" (any of them matches). */
  review?: string;
  outcome?: string;
  tag?: string;
  dataset?: string;
  /** A trade to open in the Journal. */
  trade?: string;
}

const REVIEW = ['pending', 'ready', 'reviewed'];
const OUTCOME = ['win', 'loss', 'breakeven'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A link to the Journal with these filters; `base` '#/performance' gives the same filters in Analyse. */
export function journalLink(q: Partial<JournalQuery>, base = '#/journal'): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q.dims ?? {})) if (v) p.set(k, v);
  for (const k of ['from', 'to', 'review', 'outcome', 'tag', 'dataset', 'trade'] as const) if (q[k]) p.set(k, q[k]!);
  const s = p.toString();
  return `${base}${s ? `?${s}` : ''}`;
}

/** Reads a hash like "#/journal?setup=3%20Touch"; unknown keys and bad values are ignored. */
export function parseJournalQuery(hash: string): JournalQuery {
  const i = hash.indexOf('?');
  const p = new URLSearchParams(i < 0 ? '' : hash.slice(i + 1));
  const q: JournalQuery = { dims: {} };
  for (const [k, v] of p) {
    if (!v) continue;
    if (DIMENSIONS.some((d) => d.key === k)) q.dims[k] = v;
    else if ((k === 'from' || k === 'to') && DATE.test(v)) q[k] = v;
    else if (k === 'review' || k === 'outcome') {
      const ok = v.split('|').filter((x) => (k === 'review' ? REVIEW : OUTCOME).includes(x));
      if (ok.length) q[k] = ok.join('|');
    } else if (k === 'tag' || k === 'dataset' || k === 'trade') q[k] = v;
  }
  return q;
}
