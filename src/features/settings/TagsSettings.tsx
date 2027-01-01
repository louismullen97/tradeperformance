import { useEffect, useMemo, useState } from 'react';
import type { DataSourceConnector } from '../../domain/source/types';
import { renameChanges, saveTagGroups, tagGroups, type TagGroup } from '../../domain/tags/groups';
import { hiddenTags, setTagHidden } from '../../domain/tags/hidden';
import type { TradeRepository } from '../../domain/trades/repository';
import type { StandardTrade } from '../../domain/trades/types';
import type { TradeSync } from '../../domain/trades/writeback';
import { PageHeader } from '../../ui/PageHeader';
import { CARD_FIELDS, useTradeEditing } from '../review/useTradeEditing';
import { SETTINGS_TABS } from './SettingsPage';

const lc = (s: string) => s.toLowerCase();

/** Settings → Tags: rename or remove a tag on every trade, and make your own groups for the tag pickers. */
export function TagsSettings({ trades: repo, sync, connector, live }: { trades: TradeRepository; sync: TradeSync; connector: DataSourceConnector; live: boolean }) {
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  useEffect(() => void repo.list().then(setAll), [repo]);
  const editing = useTradeEditing(all, setAll, { sync, connector, live });
  const [groups, setGroups] = useState(tagGroups);
  const [hidden, setHidden] = useState(hiddenTags);
  const [q, setQ] = useState('');
  const [over, setOver] = useState<number | null>(null);
  const saveGroups = (g: TagGroup[]) => (setGroups(g), saveTagGroups(g));

  // Every tag: used on trades, or offered by the journal's columns, with how many trades use it.
  const tags = useMemo(() => {
    const n = new Map<string, number>();
    for (const k of CARD_FIELDS) for (const o of editing.options[k] ?? []) if (!n.has(o)) n.set(o, 0);
    for (const t of all ?? []) for (const tag of new Set(CARD_FIELDS.flatMap((k) => (Array.isArray(t.optional[k]) ? (t.optional[k] as string[]) : [])))) n.set(tag, (n.get(tag) ?? 0) + 1);
    return [...n].filter(([tag]) => !hidden.includes(`*:${lc(tag)}`)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [all, editing.options, hidden]);
  const onTrades = (tag: string) => (all ?? []).filter((t) => Object.keys(renameChanges(t.optional, CARD_FIELDS, tag, '')).length);
  const hideEverywhere = (tag: string) => (setTagHidden('*', tag, true), setHidden(hiddenTags()));

  const rename = (from: string) => {
    const to = window.prompt(`Rename “${from}” on every trade to:`, from)?.trim().replace(/,/g, ' ');
    if (!to || to === from) return;
    const same = tags.find(([t]) => t !== from && lc(t) === lc(to))?.[0];
    if (same && !window.confirm(`“${same}” already exists. Merge “${from}” into it? Trades with both keep one.`)) return;
    const target = same ?? to;
    const ts = onTrades(from);
    if (ts.length) editing.onEditAll(ts, (t) => renameChanges(t.optional, CARD_FIELDS, from, target), `Renamed “${from}” to “${target}” on ${ts.length} trade${ts.length === 1 ? '' : 's'}`);
    saveGroups(groups.map((g) => ({ ...g, tags: g.tags.map((x) => (x === from ? target : x)) })));
    // The journal column keeps the old option; take it off the pickers.
    hideEverywhere(from);
  };
  const remove = (from: string, n: number) => {
    if (n && !window.confirm(`Remove “${from}” from ${n} trade${n === 1 ? '' : 's'}? You can undo straight after.`)) return;
    const ts = onTrades(from);
    if (ts.length) editing.onEditAll(ts, (t) => renameChanges(t.optional, CARD_FIELDS, from, ''), `Removed “${from}” from ${ts.length} trade${ts.length === 1 ? '' : 's'}`);
    saveGroups(groups.map((g) => ({ ...g, tags: g.tags.filter((x) => x !== from) })));
    hideEverywhere(from);
  };
  /** Adds a tag to group i; dragged from another group (`from`), it moves. */
  const addTo = (i: number, typed: string, from?: number) => {
    const tag = tags.find(([t]) => lc(t) === lc(typed.trim()))?.[0];
    if (tag) saveGroups(groups.map((g, j) => (j === i ? { ...g, tags: [...g.tags, tag] } : j === from ? { ...g, tags: g.tags.filter((x) => x !== tag) } : g)));
    return !!tag;
  };
  const drag = (tag: string, from?: number) => (e: React.DragEvent) => {
    e.dataTransfer.setData('text/plain', JSON.stringify({ tag, from }));
    e.dataTransfer.effectAllowed = 'copyMove';
  };
  const drop = (i: number) => ({
    onDragOver: (e: React.DragEvent) => (e.preventDefault(), setOver(i)),
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setOver(null);
      try {
        const d = JSON.parse(e.dataTransfer.getData('text/plain')) as { tag: string; from?: number };
        if (d.from !== i) addTo(i, d.tag, d.from);
      } catch {
        /* not one of our tags */
      }
    },
  });
  const newGroup = () => saveGroups([...groups, { name: `Group ${groups.length + 1}`, tags: [] }]);
  const groupsOf = (tag: string) => groups.filter((g) => g.tags.some((x) => lc(x) === lc(tag))).map((g) => g.name);
  const shown = tags.filter(([t]) => lc(t).includes(lc(q.trim())));
  const removed = hidden.filter((k) => k.startsWith('*:')).map((k) => k.slice(2));

  return (
    <div className="page">
      <PageHeader title="Settings" tabs={SETTINGS_TABS} activeTab="tags" description="Rename or remove a tag on every trade, and group tags your way in the tag pickers." />

      <section className="panel tags-set">
        <header>
          <h2 className="section-title">Groups</h2>
          <p className="small muted">Drag a tag into a group (or type it in the group's box). Each group shows as its own heading in a trade's tag lists, in this order, with ungrouped tags under “Other”. A tag can be in more than one group.</p>
        </header>
        <div className="tags-set__pool">
          <div className="tags-set__head">
            <b>All tags · {tags.length}</b>
            <input className="input input--sm" type="search" placeholder="Search tags" aria-label="Search tags" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="tag-picker">
            {shown.map(([t, n]) => (
              <span key={t} className={`tag-toggle tags-set__chip ${groupsOf(t).length ? 'is-grouped' : ''}`} draggable onDragStart={drag(t)} title={groupsOf(t).length ? `In ${groupsOf(t).join(', ')}` : 'Not in a group yet'}>
                {t} <span className="tag-toggle__count">{n}</span>
              </span>
            ))}
            {!shown.length && <span className="small muted">{tags.length ? 'No tag matches.' : 'No tags yet.'}</span>}
          </div>
          <p className="small muted">Faded tags are already in a group.</p>
        </div>
        {groups.map((g, i) => (
          <div key={i} className={`tags-set__group ${over === i ? 'is-over' : ''}`} {...drop(i)}>
            <div className="tags-set__grouphead">
              <input className="input input--sm" aria-label="Group name" defaultValue={g.name} onBlur={(e) => e.target.value.trim() && e.target.value !== g.name && saveGroups(groups.map((x, j) => (j === i ? { ...x, name: e.target.value.trim() } : x)))} />
              <button className="btn btn--ghost btn--sm" disabled={i === 0} aria-label={`Move ${g.name} up`} onClick={() => saveGroups([...groups.slice(0, i - 1), g, groups[i - 1], ...groups.slice(i + 1)])}>↑</button>
              <button className="btn btn--ghost btn--sm" onClick={() => window.confirm(`Delete the group “${g.name}”? Its tags stay.`) && saveGroups(groups.filter((_, j) => j !== i))}>Delete group</button>
            </div>
            <div className="tag-picker">
              {!g.tags.length && <span className="small muted">Drop tags here</span>}
              {g.tags.map((t) => (
                <span key={t} className="tag-toggle is-active tags-set__chip" draggable onDragStart={drag(t, i)}>
                  {t}
                  <button className="tag-toggle__remove" aria-label={`Take ${t} out of ${g.name}`} onClick={() => saveGroups(groups.map((x, j) => (j === i ? { ...x, tags: x.tags.filter((y) => y !== t) } : x)))}>×</button>
                </span>
              ))}
              <form className="tag-picker__add" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget.elements[0] as HTMLInputElement; if (addTo(i, f.value)) f.value = ''; }}>
                <input list="tags-set-all" placeholder="+ Add tag" aria-label={`Add a tag to ${g.name}`} />
              </form>
            </div>
          </div>
        ))}
        <datalist id="tags-set-all">{tags.map(([t]) => <option key={t} value={t} />)}</datalist>
        <div><button className="btn btn--sm" onClick={newGroup}>+ Add group</button></div>
      </section>

      <section className="panel tags-set">
        <header className="tags-set__head">
          <div>
            <h2 className="section-title">Rename or remove</h2>
            <p className="small muted">Changes every trade that has the tag, in Notion too, with Undo straight after. Renaming to a tag that exists merges the two.</p>
          </div>
        </header>
        <div className="table-wrap">
          <table className="year-table">
            <thead><tr><th>Tag</th><th className="num">Trades</th><th>Groups</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {shown.map(([t, n]) => (
                <tr key={t}>
                  <td>{t}</td>
                  <td className="num">{n}</td>
                  <td className="small muted">{groupsOf(t).join(', ')}</td>
                  <td className="tags-set__acts">
                    <button className="btn btn--ghost btn--sm" onClick={() => rename(t)}>Rename</button>
                    <button className="btn btn--ghost btn--sm" onClick={() => remove(t, n)}>Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {removed.length > 0 && (
          <details>
            <summary className="small muted">Removed from the pickers · {removed.length}</summary>
            <div className="tag-picker">
              {removed.map((t) => (
                <button key={t} className="tag-toggle" title="Offer it in the pickers again" onClick={() => (setTagHidden('*', t, false), setHidden(hiddenTags()))}>{t} · show again</button>
              ))}
            </div>
          </details>
        )}
      </section>
    </div>
  );
}
