import { useEffect, useState } from 'react';
import { TRADE_FIELDS } from '../../domain/fields/registry';
import { CUSTOM_TAG_PREFIX } from '../../domain/import/importService';
import { loadLabProjects } from '../../domain/lab/projects';
import { plainError } from '../../domain/plainError';
import type { DataSourceConnector } from '../../domain/source/types';
import { tradeStatus } from '../../domain/trades/status';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import type { TradeSync } from '../../domain/trades/writeback';
import { ensureColumn, trashPage } from '../../sources/http/reviewPublisher';
import { uniqueNoCase } from '../../domain/text/uniqueNoCase';
import { PairPicker } from '../../ui/PairPicker';
import { TagPicker } from '../../ui/TagPicker';
import type { TradeEditing } from '../review/useTradeEditing';

const MAIN = ['currency_pair', 'trade_date', 'setup', 'risk_percentage', 'profit_loss_percentage'] as const;
type Main = (typeof MAIN)[number];
/** Everything a quick log can get wrong, in the order it was logged. */
const EDITABLE = ['currency_pair', 'direction', 'trade_date', 'setup', 'timeframe', 'entry_type', 'stop_loss_pips', 'risk_percentage', 'profit_loss_percentage', 'account', 'trading_session', 'trade_grade', 'management_style', 'entry_price', 'exit_price', 'date_closed', 'missed_reason'];

/** "CTI [1], Leveraged" or a list → each account on its own. */
export const accountsOf = (v: TradeFieldValue) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' && v ? v.split(/\s*,\s*/) : []).filter(Boolean);

const valueOf = (t: StandardTrade, k: string): TradeFieldValue => ((MAIN as readonly string[]).includes(k) ? t[k as Main] : t.optional[k]) ?? null;
const same = (a: TradeFieldValue, b: TradeFieldValue) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Setup as a list of your setups; "New setup…" swaps in a box to type one. */
function SetupPick({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  const list = value && !options.includes(value) ? [value, ...options] : options;
  const [typing, setTyping] = useState(!list.length);
  if (typing) return <input className="input input--sm" autoFocus value={value} placeholder="New setup" onChange={(e) => onChange(e.target.value)} />;
  return (
    <select className="input input--sm" value={value} onChange={(e) => (e.target.value === '\u0000new' ? (setTyping(true), onChange('')) : onChange(e.target.value))}>
      <option value="">—</option>
      {list.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
      <option value={'\u0000new'}>+ New setup…</option>
    </select>
  );
}

/** The trade's details as a form: fix the pair, setup, timeframe, entry type, stop loss… without going to Notion. */
export function EditDetails({ t, trades, editing, onDone }: { t: StandardTrade; trades: StandardTrade[]; editing: TradeEditing; onDone: () => void }) {
  const has = (k: string) => (MAIN as readonly string[]).includes(k) || !editing.fields || editing.fields.has(k);
  const keys = EDITABLE.filter((k) => has(k) && !(k === 'profit_loss_percentage' && tradeStatus(t) === 'open') && !(k === 'missed_reason' && tradeStatus(t) !== 'missed'));
  const [draft, setDraft] = useState<Record<string, TradeFieldValue>>(() => Object.fromEntries(keys.map((k) => [k, k === 'account' ? accountsOf(valueOf(t, k)) : valueOf(t, k)])));
  const set = (k: string, v: TradeFieldValue) => setDraft((d) => ({ ...d, [k]: v === '' ? null : v }));
  const opts = (k: string) => {
    // Fixed choices (Direction) offer only their own values, never Notion's "Long" next to the stored "long".
    const vocab = TRADE_FIELDS.find((f) => f.key === k)?.vocabulary;
    if (vocab) return Object.keys(vocab);
    return uniqueNoCase([...(editing.options[k] ?? []), ...trades.map((x) => valueOf(x, k)).filter((v): v is string => typeof v === 'string' && !!v)]).sort((a, b) => a.localeCompare(b));
  };
  const save = () => {
    const changes = Object.fromEntries(keys.filter((k) => !same(draft[k], k === 'account' ? accountsOf(valueOf(t, k)) : valueOf(t, k))).map((k) => [k, draft[k]]));
    // A changed P/L or risk changes the R it made.
    const pl = (draft.profit_loss_percentage ?? t.profit_loss_percentage) as number;
    const risk = (draft.risk_percentage ?? t.risk_percentage) as number;
    if (('profit_loss_percentage' in changes || 'risk_percentage' in changes) && tradeStatus(t) !== 'open' && risk) changes.result_r = Math.round((pl / risk) * 100) / 100;
    if (Object.keys(changes).length) editing.onEdit(t, changes);
    onDone();
  };
  return (
    <form className="trade-edit" onSubmit={(e) => (e.preventDefault(), save())}>
      {keys.map((k) => {
        const def = TRADE_FIELDS.find((f) => f.key === k)!;
        const v = draft[k];
        if (k === 'account')
          return (
            <div key={k} className="field">
              <TagPicker label={def.label} tone="neutral" options={[...new Set([...opts(k).flatMap((o) => accountsOf(o)), ...trades.flatMap((x) => accountsOf(x.optional.account))])]} value={(v as string[]) ?? []} onChange={(x) => set(k, x)} />
            </div>
          );
        return (
          <label key={k} className="field">
            <span className="label">{def.label}</span>
            {k === 'currency_pair' ? (
              <PairPicker value={String(v ?? '')} options={opts(k)} onChange={(x) => set(k, x)} />
            ) : def.valueKind === 'number' ? (
              <input className="input input--sm" type="number" step="any" value={v === null ? '' : String(v)} onChange={(e) => set(k, e.target.value === '' ? null : Number(e.target.value))} />
            ) : def.valueKind === 'date' ? (
              <input className="input input--sm" type="date" value={String(v ?? '').slice(0, 10)} onChange={(e) => set(k, e.target.value)} />
            ) : k === 'setup' ? (
              <SetupPick value={String(v ?? '')} options={opts(k)} onChange={(x) => set(k, x)} />
            ) : opts(k).length ? (
              <select className="input input--sm" value={String(v ?? '')} onChange={(e) => set(k, e.target.value)}>
                <option value="">—</option>
                {opts(k).map((o) => (
                  <option key={o} value={o}>
                    {def.vocabulary ? o[0].toUpperCase() + o.slice(1) : o}
                  </option>
                ))}
              </select>
            ) : (
              <>
                <input className="input input--sm" list={`edit-${k}`} value={String(v ?? '')} onChange={(e) => set(k, e.target.value)} />
                <datalist id={`edit-${k}`}>{opts(k).filter((o) => o !== 'Unassigned').map((o) => <option key={o} value={o} />)}</datalist>
              </>
            )}
          </label>
        );
      })}
      <div className="trade-edit__actions">
        <button type="submit" className="btn btn--primary btn--sm">
          Save changes
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// Live-only details a test doesn't take: its own account, psychology and review.
const NOT_IN_TEST = new Set(['account', 'screenshots', 'pre_psychology_tags', 'during_psychology_tags', 'management_tags', 'post_psychology_tags', 'psychology_tags', 'behaviour_tags', 'psychology_review_tags', 'review_status', 'review_rating', 'trade_source', 'lab_project', 'missed_reason']);

/** Copies a trade already in the journal into a Lab project, e.g. going back through the year. */
/** True when the test already holds this trade (same pair, same day there). */
export const testHolds = (all: StandardTrade[], datasetId: string, t: StandardTrade) =>
  all.some((c) => c.source.datasetId === datasetId && c.currency_pair === t.currency_pair && c.trade_date.slice(0, 10) === t.trade_date.slice(0, 10));

/** Copies a journal trade into a Lab test's database: the columns the test has, without live-only details. */
export async function copyToTest(t: StandardTrade, p: { datasetId: string; name: string }, sync: TradeSync, connector: DataSourceConnector) {
  const id = p.datasetId;
  const schema = await connector.getSchema(id);
  const cols = await sync.columnsFor(id, schema);
  const prop = (k: string) => schema.properties.find((x) => x.id === cols[k]);
  const all: Record<string, TradeFieldValue> = { ...t.optional, trade_date: t.trade_date, currency_pair: t.currency_pair, setup: t.setup, risk_percentage: t.risk_percentage };
  if (tradeStatus(t) !== 'open') Object.assign(all, { profit_loss_percentage: t.profit_loss_percentage, result_r: t.result_r });
  // Only plain columns can be written: a formula Result R works itself out there.
  const fields = Object.fromEntries(Object.entries(all).filter(([k]) => !NOT_IN_TEST.has(k) && !k.startsWith(CUSTOM_TAG_PREFIX) && !['formula', 'rollup'].includes(prop(k)?.nativeType ?? '')));
  return sync.log({ id, name: p.name }, fields, (k, v) => (prop(k)?.numberFormat === 'percent' && typeof v === 'number' ? v / 100 : v));
}

/** Takes test copies back out: their Notion pages go to Notion's trash (restorable there for 30 days). */
export async function removeCopies(copies: StandardTrade[], sync: TradeSync) {
  for (const c of copies) {
    if (c.source.recordId) await trashPage('/api/notion', c.source.datasetId, c.source.recordId);
    await sync.remove(c);
  }
}

export function AddToTest({ t, sync, connector, all = [], onAdded }: { t: StandardTrade; sync: TradeSync; connector: DataSourceConnector; /** Every trade, to see which tests already hold this one. */ all?: StandardTrade[]; onAdded?: () => void }) {
  const projects = loadLabProjects().filter((p) => !p.archived && p.datasetId !== t.source.datasetId);
  const [state, setState] = useState<{ busy?: boolean; done?: string[]; error?: string }>({});
  // Already in a test (same pair, same day there): never offered twice, so a test never holds two copies.
  const holds = (id: string) => testHolds(all, id, t);
  const inTests = projects.filter((p) => holds(p.datasetId) || state.done?.includes(p.name)).map((p) => p.name);
  if (!projects.length || t.source.kind !== 'notion') return null;
  const add = async (id: string) => {
    const p = projects.find((x) => x.datasetId === id);
    if (!p) return;
    setState((s) => ({ ...s, busy: true, error: undefined }));
    try {
      await copyToTest(t, p, sync, connector);
      setState((s) => ({ done: [...(s.done ?? []), p.name] }));
      onAdded?.();
    } catch (e) {
      setState((s) => ({ ...s, busy: false, error: plainError(e, "Couldn't add it to that test.") }));
    }
  };
  return (
    <div className="trade-test">
      <select className="input input--sm" aria-label="Add this trade to a test" value="" disabled={state.busy} onChange={(e) => void add(e.target.value)}>
        <option value="">{state.busy ? 'Adding…' : '+ Add to test'}</option>
        {projects.map((p) => (
          <option key={p.datasetId} value={p.datasetId} disabled={inTests.includes(p.name)}>
            {inTests.includes(p.name) ? `✓ ${p.name}` : p.name}
          </option>
        ))}
      </select>
      {inTests.length > 0 && <span className="small num-gain">In {inTests.join(', ')}</span>}
      {state.error && <span className="small num-loss" role="alert"> {state.error}</span>}
    </div>
  );
}

/** The journal's own tag categories (e.g. Alternate entries): tag the trade, or add a new category as a Notion column. */
export function Categories({ t, sync, connector, editing, live }: { t: StandardTrade; sync: TradeSync; connector: DataSourceConnector; editing: TradeEditing; live: boolean }) {
  const [cats, setCats] = useState<{ id: string; name: string; options: string[] }[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const ds = t.source.datasetId;
  const notion = live && t.source.kind === 'notion';
  useEffect(() => {
    if (!notion) return;
    let on = true;
    // A category is any multi-select column no field reads (the same rule as Log trade).
    void Promise.all([connector.getSchema(ds), sync.columns(t)])
      .then(([schema, cols]) => {
        const mapped = new Set(Object.values(cols));
        if (on) setCats(schema.properties.filter((p) => p.type === 'multi_select' && !mapped.has(p.id)).map((p) => ({ id: p.id, name: p.name, options: p.options ?? [] })));
      })
      .catch(() => on && setCats([]));
    return () => {
      on = false;
    };
  }, [ds, notion]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!notion || !cats) return null;
  const add = async () => {
    const n = name.trim();
    setAdding(false);
    setName('');
    if (!n || cats.some((c) => c.name.toLowerCase() === n.toLowerCase())) return;
    try {
      const id = await ensureColumn('/api/notion', ds, n, 'multi_select');
      setCats((c) => [...(c ?? []), { id, name: n, options: [] }]);
    } catch (e) {
      setError(plainError(e, "Couldn't add that category."));
    }
  };
  return (
    <div className="trade-cats">
      {cats.map((c) => {
        const key = `${CUSTOM_TAG_PREFIX}${c.name}`;
        const value = accountsOf(t.optional[key] ?? null);
        return (
          <div key={c.id} className="field">
            <TagPicker label={c.name} tone="neutral" options={c.options} value={value} onChange={(x) => editing.onEdit(t, { [key]: x }, { [c.id]: x })} />
          </div>
        );
      })}
      {adding ? (
        <form onSubmit={(e) => (e.preventDefault(), void add())}>
          <input className="input input--sm" autoFocus aria-label="New category name" placeholder="e.g. Alternate entries" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void add()} onKeyDown={(e) => e.key === 'Escape' && (setName(''), setAdding(false))} />
        </form>
      ) : (
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setAdding(true)}>
          + Category
        </button>
      )}
      {error && <span className="small num-loss" role="alert">{error}</span>}
    </div>
  );
}
