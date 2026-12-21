import { useEffect, useRef, useState } from 'react';
import { TRADE_FIELDS } from '../../domain/fields/registry';
import { plainError } from '../../domain/plainError';
import type { DataSourceConnector, SourceProperty } from '../../domain/source/types';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import type { TradeSync } from '../../domain/trades/writeback';
import { applyVocabulary } from '../../domain/validation/coerce';
import { fmtDate, Icon, Spinner } from '../../ui/primitives';

const STATUS = TRADE_FIELDS.find((f) => f.key === 'trade_status')!;
const today = () => new Date().toLocaleDateString('en-CA');

type Props = Record<string, SourceProperty>;

/** The trade's closing columns: its Notion columns, or local fields for a trade logged in Tradelens. */
async function columnsOf(trade: StandardTrade, sync: TradeSync, connector: DataSourceConnector): Promise<Props> {
  if (trade.source.kind !== 'notion') return { date_closed: LOCAL, exit_price: { ...LOCAL, type: 'number' } };
  const [cols, schema] = await Promise.all([sync.columns(trade), connector.getSchema(trade.source.datasetId)]);
  const byId = new Map(schema.properties.map((p) => [p.id, p]));
  return Object.fromEntries(Object.entries(cols).flatMap(([k, id]) => (byId.has(id) ? [[k, byId.get(id)!]] : [])));
}

/** The journal's own word for a taken trade; a select column can take a new "Taken" option. */
const takenOf = (props: Props) =>
  props.trade_status?.options?.find((o) => {
    const r = applyVocabulary(STATUS, o);
    return r.status === 'ok' && r.value === 'taken';
  }) ?? (props.trade_status?.nativeType === 'select' ? 'Taken' : null);

function closeWith(trade: StandardTrade, props: Props, value: number, exit: string, sync: TradeSync) {
  const takenOption = takenOf(props);
  const changes: Record<string, TradeFieldValue> = {
    trade_status: 'taken',
    profit_loss_percentage: value,
    result_r: trade.risk_percentage ? Math.round((value / trade.risk_percentage) * 100) / 100 : 0,
  };
  if (props.date_closed) changes.date_closed = today();
  if (props.exit_price && exit !== '') changes.exit_price = Number(exit);
  if (props.review_status) changes.review_status = 'Pending review';
  return sync.edit(trade, changes, (k, v) => {
    if (k === 'trade_status') return takenOption ?? undefined;
    // Result R is often a formula in Notion; only a plain number column can be written.
    if (k === 'result_r') return props.result_r?.nativeType === 'number' ? v : undefined;
    if (k === 'profit_loss_percentage' && props[k]?.numberFormat === 'percent' && typeof v === 'number') return v / 100;
    return v;
  });
}

/** Close an open trade: enter its P/L; it becomes a taken trade, ready to assess, in Tradelens and Notion. */
const LOCAL: SourceProperty = { id: '', name: '', type: 'date', nativeType: 'local' };

export function CloseTradeDialog({
  trade,
  copies = [],
  sync,
  connector,
  onClose,
  onClosed,
}: {
  trade: StandardTrade | null;
  /** Its copies in Lab projects ("Also a test in…"), closed with the same result. */
  copies?: StandardTrade[];
  sync: TradeSync;
  connector: DataSourceConnector;
  onClose: () => void;
  onClosed: (t: StandardTrade) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [pl, setPl] = useState('');
  const [exit, setExit] = useState('');
  const [props, setProps] = useState<Record<string, SourceProperty> | null>(null);
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const sending = state.kind === 'sending';

  useEffect(() => {
    const d = ref.current;
    if (trade && d && !d.open) d.showModal();
    if (!trade && d?.open) d.close();
    if (!trade) return;
    setPl('');
    setExit('');
    setState({ kind: 'idle' });
    setProps(null);
    void (async () => {
      try {
        setProps(await columnsOf(trade, sync, connector));
      } catch (e) {
        setState({ kind: 'error', message: plainError(e, "Couldn't read the journal's columns.") });
      }
    })();
  }, [trade, sync, connector]);

  const submit = async () => {
    if (!trade || !props) return;
    const value = Number(pl);
    if (props.trade_status && !takenOf(props)) {
      setState({ kind: 'error', message: 'Your Trade Status column has no “Taken” option. Add one in Notion, then try again.' });
      return;
    }
    setState({ kind: 'sending' });
    try {
      const updated = await closeWith(trade, props, value, exit, sync);
      for (const c of copies) {
        try {
          await closeWith(c, await columnsOf(c, sync, connector), value, exit, sync);
        } catch {
          // shortcut: a copy that fails to close stays open in its project, close it there; no retry
        }
      }
      onClosed(updated);
      onClose();
    } catch (e) {
      setState({ kind: 'error', message: plainError(e) });
    }
  };

  return (
    <dialog ref={ref} className="dialog" onClose={onClose} onCancel={(e) => sending && e.preventDefault()} aria-labelledby="close-trade-title">
      <header className="dialog__head">
        <div>
          <h2 id="close-trade-title" className="section-title">
            Close trade
          </h2>
          {trade && (
            <p className="section-sub">
              {trade.currency_pair} · {trade.setup} · opened {fmtDate(trade.trade_date)}
            </p>
          )}
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close" disabled={sending}>
          <Icon name="x" size={14} />
        </button>
      </header>
      <div className="dialog__body quick-log">
        {!props ? (
          state.kind !== 'error' && (
            <p className="muted">
              <Spinner /> Reading your journal…
            </p>
          )
        ) : (
          <div className="quick-log__grid">
            <label className="field">
              <span className="label">P/L %</span>
              <span className="input-unit">
                <input className="quick-log__input" type="number" inputMode="decimal" step="any" value={pl} onChange={(e) => setPl(e.target.value)} disabled={sending} autoFocus />
                <span>%</span>
              </span>
            </label>
            {props.exit_price && (
              <label className="field">
                <span className="label">Exit price (optional)</span>
                <input className="quick-log__input" type="number" inputMode="decimal" step="any" value={exit} onChange={(e) => setExit(e.target.value)} disabled={sending} />
              </label>
            )}
          </div>
        )}
        {state.kind === 'error' && (
          <p className="notice notice--error" role="alert">
            <Icon name="alert" size={14} /> {state.message}
          </p>
        )}
        <div className="dialog__actions">
          <button className="btn btn--ghost" onClick={onClose} disabled={sending}>
            Cancel
          </button>
          <button className="btn btn--primary" onClick={() => void submit()} disabled={!props || pl === '' || !Number.isFinite(Number(pl)) || sending}>
            {sending ? (
              <>
                <Spinner /> Saving…
              </>
            ) : (
              'Close trade'
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
}
