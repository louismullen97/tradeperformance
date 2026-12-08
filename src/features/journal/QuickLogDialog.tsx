import { useEffect, useRef, useState } from 'react';
import { TRADE_FIELDS } from '../../domain/fields/registry';
import type { DataSourceConnector, SourceProperty } from '../../domain/source/types';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import type { TradeSync } from '../../domain/trades/writeback';
import { Icon, Spinner } from '../../ui/primitives';
import { TagPicker } from '../../ui/TagPicker';

/** What you log at the time of the trade. Post-trade fields are filled in later, in the weekly review. */
const FIELDS = [
  'trade_date', 'currency_pair', 'direction', 'setup', 'trading_session', 'timeframe', 'entry_type', 'management_style', 'account',
  'risk_percentage', 'profit_loss_percentage', 'execution_rating', 'technical_tags', 'psychology_tags',
];
const REQUIRED = new Set(['trade_date', 'currency_pair', 'setup', 'risk_percentage', 'profit_loss_percentage']);
const DEF = new Map(TRADE_FIELDS.map((f) => [f.key, f]));
const today = () => new Date().toLocaleDateString('en-CA');

/** "Log trade": the pre-trade basics, written straight to a new page in the Notion journal. */
export function QuickLogDialog({
  open,
  onClose,
  onLogged,
  sync,
  connector,
  datasets,
}: {
  open: boolean;
  onClose: () => void;
  onLogged: (t: StandardTrade) => void;
  sync: TradeSync;
  connector: DataSourceConnector;
  /** Journals with trades in Tradelens, most recent first. */
  datasets: { id: string; name: string }[];
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [datasetId, setDatasetId] = useState('');
  const [props, setProps] = useState<Record<string, SourceProperty> | null>(null);
  const [values, setValues] = useState<Record<string, TradeFieldValue>>({});
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });

  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
    if (!open && d?.open) d.close();
    if (open) {
      setValues({ trade_date: today() });
      setState({ kind: 'idle' });
      setDatasetId((id) => id || datasets[0]?.id || '');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // The journal's columns (by field key) with their options and number formats.
  useEffect(() => {
    if (!open || !datasetId) return;
    setProps(null);
    void (async () => {
      try {
        const [cols, schema] = await Promise.all([sync.columnsOf(datasetId), connector.getSchema(datasetId)]);
        const byId = new Map(schema.properties.map((p) => [p.id, p]));
        setProps(Object.fromEntries(Object.entries(cols).flatMap(([k, id]) => (byId.has(id) ? [[k, byId.get(id)!]] : []))));
      } catch (e) {
        setState({ kind: 'error', message: e instanceof Error ? e.message : "Couldn't read the journal's columns." });
      }
    })();
  }, [open, datasetId, sync, connector]);

  const shown = FIELDS.filter((k) => props?.[k]);
  const set = (k: string, v: TradeFieldValue) => setValues((prev) => ({ ...prev, [k]: v }));
  const missing = [...REQUIRED].filter((k) => props?.[k] && (values[k] === undefined || values[k] === null || values[k] === ''));
  const sending = state.kind === 'sending';

  const submit = async () => {
    const ds = datasets.find((d) => d.id === datasetId);
    if (!ds || !props) return;
    setState({ kind: 'sending' });
    const extra: Record<string, TradeFieldValue> = {};
    const taken = props.trade_status?.options?.find((o) => /taken/i.test(o)) ?? null;
    if (taken) extra.trade_status = taken;
    if (props.review_status) extra.review_status = 'Pending review';
    try {
      const trade = await sync.log(ds, { ...values, ...extra }, (k, v) =>
        DEF.get(k)?.unit === 'percent' && props[k]?.numberFormat === 'percent' && typeof v === 'number' ? v / 100 : v,
      );
      onLogged(trade);
      onClose();
    } catch (e) {
      setState({ kind: 'error', message: e instanceof Error ? e.message : 'Something went wrong.' });
    }
  };

  const input = (k: string) => {
    const def = DEF.get(k)!;
    const prop = props![k];
    const label = `${def.label}${REQUIRED.has(k) ? '' : ' (optional)'}`;
    const v = values[k];
    if (def.valueKind === 'string_list')
      return <TagPicker key={k} label={label} tone="neutral" options={prop.options ?? []} value={Array.isArray(v) ? v : []} onChange={(x) => set(k, x)} />;
    if (k === 'execution_rating')
      return (
        <div key={k} className="field">
          <span className="label">Rating at the time (optional)</span>
          <span className="rate-picker" role="radiogroup" aria-label="Rating at the time">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={v === n} className={`rate-picker__btn ${v === n ? 'is-active' : ''}`} onClick={() => set(k, v === n ? null : n)}>
                {n}
              </button>
            ))}
          </span>
        </div>
      );
    if (def.valueKind === 'string' && prop.options?.length)
      return (
        <label key={k} className="field">
          <span className="label">{label}</span>
          <span className="select">
            <select value={typeof v === 'string' ? v : ''} onChange={(e) => set(k, e.target.value || null)} disabled={sending}>
              <option value="">Choose…</option>
              {prop.options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <Icon name="chevronDown" size={12} className="select__chevron" />
          </span>
        </label>
      );
    const numeric = def.valueKind === 'number';
    return (
      <label key={k} className="field">
        <span className="label">{label}</span>
        <span className={numeric && def.unit === 'percent' ? 'input-unit' : undefined}>
          <input
            className="quick-log__input"
            type={def.valueKind === 'date' ? 'date' : numeric ? 'number' : 'text'}
            inputMode={numeric ? 'decimal' : undefined}
            step={numeric ? 'any' : undefined}
            value={v === null || v === undefined ? '' : String(v)}
            onChange={(e) => set(k, numeric ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value)}
            disabled={sending}
          />
          {numeric && def.unit === 'percent' && <span>%</span>}
        </span>
      </label>
    );
  };

  return (
    <dialog ref={ref} className="dialog" onClose={onClose} onCancel={(e) => sending && e.preventDefault()} aria-labelledby="quick-log-title">
      <header className="dialog__head">
        <div>
          <h2 id="quick-log-title" className="section-title">
            Log trade
          </h2>
          <p className="section-sub">The basics now. Behaviour, review tags and lessons come in your weekly review.</p>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close" disabled={sending}>
          <Icon name="x" size={14} />
        </button>
      </header>
      <div className="dialog__body quick-log">
        {datasets.length > 1 && (
          <label className="field">
            <span className="label">Journal</span>
            <span className="select">
              <select value={datasetId} onChange={(e) => setDatasetId(e.target.value)} disabled={sending}>
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <Icon name="chevronDown" size={12} className="select__chevron" />
            </span>
          </label>
        )}
        {!props ? state.kind !== 'error' && <p className="muted"><Spinner /> Reading your journal…</p> : <div className="quick-log__grid">{shown.map(input)}</div>}
        {state.kind === 'error' && (
          <p className="notice notice--error" role="alert">
            <Icon name="alert" size={14} /> {state.message}
          </p>
        )}
        <div className="dialog__actions">
          <button className="btn btn--ghost" onClick={onClose} disabled={sending}>
            Cancel
          </button>
          <button className="btn btn--primary" onClick={() => void submit()} disabled={!props || missing.length > 0 || sending}>
            {sending ? (
              <>
                <Spinner /> Saving to Notion…
              </>
            ) : (
              'Log trade'
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
}
