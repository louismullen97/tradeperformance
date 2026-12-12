import { useEffect, useRef, useState } from 'react';
import { ACCOUNT_FIELDS, percentFixes, type AccountProfile } from '../../domain/accounts/accounts';
import { plainError } from '../../domain/plainError';
import type { DataSourceConnector, SourceProperty } from '../../domain/source/types';
import type { MappingConfigRepository } from '../../domain/mapping/repository';
import type { UpdateTradeRequest } from '../../domain/trades/writeback';
import type { TradeFieldValue } from '../../domain/trades/types';
import { Icon, Spinner } from '../../ui/primitives';
import { ensureColumn } from '../../sources/http/reviewPublisher';

type Values = Record<string, string | number | null>;

const fromProfile = (p: AccountProfile | null, name: string): Values => ({
  account_name: p?.name ?? name,
  account_type: p?.type ?? null,
  starting_balance: p?.startingBalance ?? null,
  profit_target: p?.profitTarget ?? null,
  max_drawdown: p?.maxDrawdown ?? null,
  daily_loss_limit: p?.dailyLossLimit ?? null,
  max_trades_per_day: p?.maxTradesPerDay ?? null,
  max_risk_per_trade: p?.maxRiskPerTrade ?? null,
  allowed_sessions: p?.allowedSessions?.join(', ') || null,
  drawdown_type: p?.drawdownType ?? null,
  account_status: p?.status ?? null,
  start_date: p?.startDate ?? null,
  consistency_rule: p?.consistencyRule ?? null,
  min_trading_days: p?.minTradingDays ?? null,
  deadline: p?.deadline ?? null,
  other_rules: p?.otherRules?.join('\n') || null,
});

// The dialog in three short groups, so a new account reads top to bottom.
const GROUPS: { title: string; hint?: string; keys: string[] }[] = [
  { title: 'Account', keys: ['account_name', 'account_type', 'account_status', 'starting_balance', 'start_date'] },
  { title: 'Goals', hint: 'What you need to pass or get paid.', keys: ['profit_target', 'min_trading_days', 'consistency_rule', 'deadline'] },
  { title: 'Rules', hint: 'Limits you must stay inside. Leave blank what doesn\'t apply.', keys: ['max_drawdown', 'drawdown_type', 'daily_loss_limit', 'max_trades_per_day', 'max_risk_per_trade', 'allowed_sessions', 'other_rules'] },
];
// Choices offered when Tradelens adds the column itself.
const CHOICES: Record<string, string[]> = {
  account_type: ['Challenge', 'Verification', 'Funded', 'Personal', 'Demo'],
  account_status: ['Active', 'Passed', 'Failed', 'Closed'],
  drawdown_type: ['Trailing', 'Static'],
  allowed_sessions: ['Asia', 'London', 'New York'],
};
const HINTS: Record<string, string> = {
  consistency_rule: 'No single day may make more than this share of your total profit.',
  other_rules: 'One per line, e.g. "No trading 2 minutes either side of red news".',
};
const columnType = (key: string, kind: string) => (CHOICES[key] ? (kind === 'string_list' ? 'multi_select' : 'select') : kind === 'number' ? 'number' : kind === 'date' ? 'date' : 'rich_text');

/** Add an account to the Accounts database in Notion, or edit one. Only the columns the database has are shown. */
export function AccountDialog({
  target,
  datasetId,
  connector,
  mappings,
  send,
  onClose,
  onSaved,
}: {
  /** null = closed; `profile` null = a new account (optionally named after one seen on trades). */
  target: { profile: AccountProfile | null; name: string } | null;
  datasetId: string;
  connector: DataSourceConnector;
  mappings: MappingConfigRepository;
  send: (req: UpdateTradeRequest) => Promise<unknown>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<Values>({});
  const [props, setProps] = useState<Record<string, SourceProperty> | null>(null);
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const sending = state.kind === 'sending';

  useEffect(() => {
    const d = ref.current;
    if (target && d && !d.open) d.showModal();
    if (!target && d?.open) d.close();
    if (!target) return;
    setValues(fromProfile(target.profile, target.name));
    setState({ kind: 'idle' });
    setProps(null);
    void (async () => {
      try {
        const [config, schema] = await Promise.all([mappings.find('notion', datasetId, 'accounts'), connector.getSchema(datasetId)]);
        const byId = new Map(schema.properties.map((p) => [p.id, p]));
        const mapped: Record<string, SourceProperty> = Object.fromEntries(Object.entries(config?.entries ?? {}).flatMap(([k, e]) => (e.propertyId && byId.has(e.propertyId) ? [[k, byId.get(e.propertyId)!]] : [])));
        // The account's name lives in the title column, even before a sync has matched it.
        const title = schema.properties.find((p) => p.type === 'title');
        if (!mapped.account_name && title) mapped.account_name = title;
        setProps(mapped);
      } catch (e) {
        setState({ kind: 'error', message: plainError(e, "Couldn't read the Accounts database.") });
      }
    })();
  }, [target, datasetId, connector, mappings]);

  // Every rule is offered; one without a column in Notion gets a column when you save.
  const fields = ACCOUNT_FIELDS.filter((f) => f.key !== 'account_name' || props?.[f.key]);
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const set = (k: string, v: string | number | null) => setValues((prev) => ({ ...prev, [k]: v }));

  const submit = async () => {
    if (!props || !target) return;
    setState({ kind: 'sending' });
    try {
      const out: Record<string, TradeFieldValue> = {};
      for (const f of fields) {
        const raw = values[f.key] === '' ? null : values[f.key];
        if (!props[f.key]) {
          if (raw === null || raw === undefined) continue;
          const id = await ensureColumn('/api/notion', datasetId, f.label, columnType(f.key, f.valueKind), CHOICES[f.key]);
          props[f.key] = { id, name: f.label, type: columnType(f.key, f.valueKind) } as SourceProperty;
        }
        if (f.key === 'other_rules') {
          out[props[f.key].id] = String(raw ?? '').split('\n').map((x) => x.trim()).filter(Boolean).join('\n') || null;
          continue;
        }
        // Lists are typed "London, New York"; Notion gets one option per name.
        const v = f.valueKind === 'string_list' ? String(raw ?? '').split(',').map((x) => x.trim()).filter(Boolean) : raw;
        // Percent columns hold fractions in Notion (10% = 0.1).
        out[props[f.key].id] = f.unit === 'percent' && props[f.key].numberFormat === 'percent' && typeof v === 'number' ? v / 100 : v;
      }
      await send({ dataSourceId: datasetId, pageId: target.profile?.source.recordId, values: out });
      onSaved();
      onClose();
    } catch (e) {
      setState({ kind: 'error', message: plainError(e) });
    }
  };

  return (
    <dialog ref={ref} className="dialog" onClose={onClose} onCancel={(e) => sending && e.preventDefault()} aria-labelledby="account-dialog-title">
      <header className="dialog__head">
        <div>
          <h2 id="account-dialog-title" className="section-title">
            {target?.profile ? `Edit ${target.profile.name}` : 'Add account'}
          </h2>
          <p className="section-sub">Saved to your Accounts database in Notion. The name must match the Account on your trades. Rules your database has no column for get one when you save.</p>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Close" disabled={sending}>
          <Icon name="x" size={14} />
        </button>
      </header>
      <div className="dialog__body quick-log">
        {!props ? (
          state.kind !== 'error' && (
            <p className="muted">
              <Spinner /> Reading your Accounts database…
            </p>
          )
        ) : (
          <div className="account-form">
            {GROUPS.map((g) => (
              <fieldset key={g.title} className="account-form__group">
                <legend className="account-form__legend">
                  {g.title}
                  {g.hint && <span className="small muted"> · {g.hint}</span>}
                </legend>
                <div className="quick-log__grid">
                  {g.keys.flatMap((k) => (byKey.has(k) ? [byKey.get(k)!] : [])).map((f) => {
                    const v = values[f.key];
                    const options = props[f.key]?.options?.length ? props[f.key].options : CHOICES[f.key];
                    const numeric = f.valueKind === 'number';
                    const percent = f.unit === 'percent' || f.key === 'consistency_rule';
                    const balance = typeof values.starting_balance === 'number' ? values.starting_balance : null;
                    const fixes = f.unit === 'percent' && typeof v === 'number' && v > 100 ? percentFixes(v, props[f.key]?.numberFormat === 'percent', balance) : null;
                    if (f.key === 'other_rules')
                      return (
                        <label key={f.key} className="field account-form__wide">
                          <span className="label">{f.label}</span>
                          <textarea className="textarea" rows={3} value={v === null || v === undefined ? '' : String(v)} placeholder={HINTS.other_rules} onChange={(e) => set(f.key, e.target.value)} disabled={sending} />
                        </label>
                      );
                    return (
                      <label key={f.key} className="field">
                        <span className="label">{f.label}</span>
                        {options?.length && f.valueKind !== 'string_list' ? (
                          <span className="select">
                            <select value={v === null || v === undefined ? '' : String(v)} onChange={(e) => set(f.key, e.target.value || null)} disabled={sending}>
                              <option value="">—</option>
                              {options.map((o) => (
                                <option key={o}>{o}</option>
                              ))}
                            </select>
                            <Icon name="chevronDown" size={12} className="select__chevron" />
                          </span>
                        ) : (
                          <span className={percent ? 'input-unit' : undefined}>
                            <input
                              className="quick-log__input"
                              type={f.valueKind === 'date' ? 'date' : numeric ? 'number' : 'text'}
                              inputMode={numeric ? 'decimal' : undefined}
                              step={numeric ? 'any' : undefined}
                              value={v === null || v === undefined ? '' : String(v)}
                              placeholder={f.valueKind === 'string_list' ? options?.slice(0, 3).join(', ') || f.example : undefined}
                              onChange={(e) => set(f.key, numeric ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value)}
                              disabled={sending}
                            />
                            {percent && <span>%</span>}
                          </span>
                        )}
                        {HINTS[f.key] && <span className="small muted">{HINTS[f.key]}</span>}
                        {fixes && (
                          <span className="small account-form__fix" role="note">
                            Over 100% can't be right.{' '}
                            {fixes.length === 0 && 'Enter it as a percent, e.g. 8 for 8%.'}
                            {fixes.map((x) => (
                              <button key={x.kind} type="button" className="btn btn--sm btn--pill" onClick={() => set(f.key, x.value)} disabled={sending}>
                                {x.kind === 'amount' ? `${x.amount.toLocaleString()} is an amount: use ${x.value}%` : `I meant ${x.value}%`}
                              </button>
                            ))}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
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
          <button className="btn btn--primary" onClick={() => void submit()} disabled={!props || !values.account_name || sending}>
            {sending ? (
              <>
                <Spinner /> Saving to Notion…
              </>
            ) : (
              'Save'
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
}
