import { useMemo, useState } from 'react';
import { FILTER_SEP } from '../../domain/analytics/analytics';
import { getDimension } from '../../domain/analytics/dimensions';
import { listOf, TAG_SEP, type JournalQuery } from '../../domain/journal/journalQuery';
import { tagGroups } from '../../domain/tags/tags';
import type { StandardTrade } from '../../domain/trades/types';
import { fmtDate, Icon } from '../../ui/primitives';

type Filters = JournalQuery;
const TOP = ['outcome', 'review', 'dataset', 'tag'] as const;
type Top = (typeof TOP)[number];
const isTop = (k: string): k is Top => (TOP as readonly string[]).includes(k);
const MAIN_FILTERS = ['pair', 'setup', 'timeframe', 'outcome', 'account', 'reason'];
const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x && !!x.trim()))].sort((a, b) => a.localeCompare(b));
const textOf = (t: StandardTrade, k: string) => (typeof t.optional[k] === 'string' ? (t.optional[k] as string) : null);

export const OUTCOME_LABEL = { win: 'Win', loss: 'Loss', breakeven: 'BE' };
export const REVIEW_LABEL = { pending: 'Pending', reviewed: 'Reviewed' };

interface Group {
  id: string;
  key: string;
  label: string;
  options: string[];
  labels?: Record<string, string>;
}

/**
 * Filters as a row of group buttons (Pair, Setup, Outcome, each tag group…). Pressing one opens its
 * options as outline buttons; several can be picked (any of them matches). Long lists get a search box.
 */
export function TradeFilters({ trades, filters, onChange, review = true, reason = false, outcome = true }: { trades: StandardTrade[]; filters: Filters; onChange: (f: Filters) => void; review?: boolean; reason?: boolean; outcome?: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [more, setMore] = useState(false);
  const groups = useMemo<Group[]>(() => {
    const datasets = [...new Map(trades.map((t) => [t.source.datasetId, t.source.datasetName])).entries()];
    const tagSets = tagGroups(trades)
      .map((g) => ({ g, tags: uniq(trades.flatMap(g.values)) }))
      .filter((x) => x.tags.length)
      .map(({ g, tags }) => ({ id: `tag:${g.key}`, key: 'tag', label: g.label, options: tags.map((tag) => `${g.key}${TAG_SEP}${tag}`), labels: Object.fromEntries(tags.map((tag) => [`${g.key}${TAG_SEP}${tag}`, tag])) }));
    return [
      { id: 'pair', key: 'currency_pair', label: 'Pair', options: uniq(trades.map((t) => t.currency_pair)) },
      { id: 'setup', key: 'setup', label: 'Setup', options: uniq(trades.map((t) => t.setup)) },
      { id: 'timeframe', key: 'timeframe', label: 'Timeframe', options: uniq(trades.map((t) => textOf(t, 'timeframe'))) },
      ...(reason ? [{ id: 'reason', key: 'missed_reason', label: 'Reason', options: uniq(trades.map((t) => textOf(t, 'missed_reason'))) }] : []),
      ...(outcome ? [{ id: 'outcome', key: 'outcome', label: 'Outcome', options: ['win', 'loss', 'breakeven'], labels: OUTCOME_LABEL }] : []),
      ...(review ? [{ id: 'review', key: 'review', label: 'Review', options: ['pending', 'reviewed'], labels: REVIEW_LABEL }] : []),
      { id: 'session', key: 'trading_session', label: 'Session', options: uniq(trades.map((t) => textOf(t, 'trading_session'))) },
      { id: 'management', key: 'management_style', label: 'Management', options: uniq(trades.map((t) => textOf(t, 'management_style'))) },
      { id: 'account', key: 'account', label: 'Account', options: uniq(trades.flatMap(getDimension('account').values)) },
      ...(datasets.length > 1 ? [{ id: 'dataset', key: 'dataset', label: 'Journal', options: datasets.map(([id]) => id), labels: Object.fromEntries(datasets) }] : []),
      ...tagSets,
    ].filter((g) => g.options.length);
  }, [trades, review, reason, outcome]);

  const valueOf = (k: string) => (isTop(k) ? filters[k] : filters.dims[k]);
  const picked = (g: Group) => listOf(valueOf(g.key)).filter((v) => g.options.includes(v));
  const toggle = (k: string, v: string) => {
    const cur = listOf(valueOf(k));
    const next = (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]).join(FILTER_SEP);
    onChange(isTop(k) ? { ...filters, [k]: next || undefined } : { ...filters, dims: { ...filters.dims, [k]: next } });
  };
  // Dimensions that only arrive in links (weekday, timeframe…) still show, so they can be removed.
  const linked = Object.entries(filters.dims).filter(([k, v]) => v && !groups.some((g) => g.key === k));
  const any = groups.some((g) => picked(g).length) || linked.length > 0 || !!(filters.from || filters.to);
  const current = groups.find((g) => g.id === open);
  // Pair, Setup, Timeframe, Outcome and Account up front; the rest behind "Filters", like Notion.
  const isMain = (g: Group) => MAIN_FILTERS.includes(g.id);
  const extraOn = groups.filter((g) => !isMain(g) && picked(g).length).length;
  const visible = groups.filter((g) => isMain(g) || more || g.id === open);
  const shown = current ? current.options.filter((o) => (current.labels?.[o] ?? o).toLowerCase().includes(query.trim().toLowerCase())) : [];

  return (
    <div className="filter-bar">
      <div className="filter-bar__groups" role="group" aria-label="Filter by">
        {visible.map((g) => {
          const n = picked(g).length;
          return (
            <button
              key={g.id}
              type="button"
              aria-expanded={open === g.id}
              className={`tag-toggle tag-toggle--neutral ${open === g.id ? 'is-open' : ''} ${n ? 'is-active' : ''}`}
              onClick={() => (setOpen(open === g.id ? null : g.id), setQuery(''))}
            >
              {g.label}
              {n > 0 && <span className="filter-bar__n">{n}</span>}
              <Icon name="chevronDown" size={12} className={open === g.id ? 'flip' : ''} />
            </button>
          );
        })}
        {groups.some((g) => !isMain(g)) && (
          <button type="button" aria-expanded={more} className={`tag-toggle tag-toggle--neutral filter-bar__more ${more ? 'is-open' : ''} ${extraOn ? 'is-active' : ''}`} onClick={() => setMore((m) => !m)}>
            <Icon name="menu" size={12} /> {more ? 'Fewer filters' : 'Filters'}
            {extraOn > 0 && <span className="filter-bar__n">{extraOn}</span>}
          </button>
        )}
        {any && (
          <button type="button" className="btn btn--xs btn--ghost btn--appear" onClick={() => (onChange({ dims: {} }), setOpen(null))}>
            Clear all
          </button>
        )}
      </div>
      {current && (
        <div className="filter-panel" role="group" aria-label={current.label}>
          {(current.id === 'pair' || current.options.length > 8) && (
            <input className="input filter-panel__search" type="search" placeholder={`Search ${current.label.toLowerCase()}…`} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
          )}
          <div className="filter-panel__options">
            {shown.map((o) => {
              const on = listOf(valueOf(current.key)).includes(o);
              return (
                <button key={o} type="button" aria-pressed={on} className={`tag-toggle tag-toggle--neutral ${on ? 'is-active' : ''}`} onClick={() => toggle(current.key, o)}>
                  {current.labels?.[o] ?? o}
                </button>
              );
            })}
            {!shown.length && <span className="small muted">Nothing matches “{query}”.</span>}
          </div>
        </div>
      )}
      {(linked.length > 0 || filters.from || filters.to) && (
        <div className="filter-bar__groups">
          {linked.flatMap(([k, v]) =>
            listOf(v).map((x) => (
              <button key={k + x} className="tag-toggle is-active filter-chip" onClick={() => toggle(k, x)} aria-label={`Remove ${getDimension(k).label} ${x}`}>
                {getDimension(k).label}: {x} <Icon name="x" size={12} />
              </button>
            )),
          )}
          {(filters.from || filters.to) && (
            <button className="tag-toggle is-active filter-chip" onClick={() => onChange({ ...filters, from: undefined, to: undefined })} aria-label="Remove date filter">
              {filters.from ? fmtDate(filters.from) : 'Start'} – {filters.to ? fmtDate(filters.to) : 'today'} <Icon name="x" size={12} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
