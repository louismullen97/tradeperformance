import { useEffect, useState } from 'react';
import { allAccounts, limitStatus, suspectRules, WARN_AT, type AccountProfile, type AccountProgress, type AccountRepository } from '../../domain/accounts/accounts';
import type { StandardTrade } from '../../domain/trades/types';
import { journalLink } from '../../domain/journal/journalQuery';
import { hiddenAccounts, isHidden, setHidden } from '../../domain/accounts/hidden';
import { Badge, fmtAmount, fmtPct, signTone } from '../../ui/primitives';

/** Unsigned, for limits and progress ("1.5% of 10%"). */
const pct = (n: number) => `${Number(n.toFixed(2))}%`;
const clamp = (n: number) => `${Math.max(0, Math.min(1, n)) * 100}%`;

/** A limit bar: how much of an allowed limit is used. Breached at 100%, warning from 75%. */
function LimitBar({ label, used, value, limit, unit = '%' }: { label: string; used: number | null; value: number; limit: number | null; unit?: '%' | '' }) {
  if (used === null || limit === null) return null;
  const f = unit === '%' ? pct : String;
  return (
    <div className="account__limit">
      <span className="account__limit-label">
        {label} <span className="num">{f(value)} of {f(limit)}</span>
      </span>
      <div className={`goal__bar ${used >= 1 ? 'is-breached' : used >= WARN_AT ? 'is-warning' : ''}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={value}>
        <span style={{ width: clamp(used) }} />
      </div>
    </div>
  );
}

function AccountCard({ a, links, onEdit, onRemove }: { a: AccountProgress; links?: boolean; onEdit?: (a: AccountProgress) => void; onRemove?: (a: AccountProgress) => void }) {
  const p = a.profile;
  const level = limitStatus(a).level;
  const rules = [p?.maxRiskPerTrade ? `Max risk ${pct(p.maxRiskPerTrade)} a trade` : null, p?.allowedSessions?.length ? `Sessions: ${p.allowedSessions.join(', ')}` : null].filter(Boolean);
  const passed = (a.targetProgress ?? 0) >= 1;
  const suspect = suspectRules(p);
  return (
    <article className="goal account">
      <header className="goal__head">
        <div>
          <div className="eyebrow">
            {[p?.type, p?.status, `${a.trades} ${a.trades === 1 ? 'trade' : 'trades'}`].filter(Boolean).join(' · ')}
          </div>
          <div className="strong">
            {p?.source.recordUrl ? (
              <a href={p.source.recordUrl} target="_blank" rel="noreferrer">
                {a.name}
              </a>
            ) : (
              a.name
            )}
          </div>
          <div className="goal__value">
            <span className={signTone(a.netPct)}>{fmtPct(a.netPct)}</span>
            {a.netAmount !== null && <span className="goal__target"> {fmtAmount(a.netAmount)}</span>}
          </div>
        </div>
        {level === 'breached' ? <Badge tone="negative" icon="alert">Rule broken</Badge> : level === 'warning' ? <Badge tone="warning" icon="alert">Near a limit</Badge> : passed ? <Badge tone="positive" icon="check">Target reached</Badge> : null}
      </header>
      {suspect.length > 0 && (
        <div className="account__fix" role="note">
          <p>
            <strong>{suspect.map((r) => `${r.label} reads as ${pct(r.value)}`).join(', ')}.</strong> That can't be right: it may be an amount, or a whole number typed into a % column in
            Notion. Left out of the bars below until it's fixed.
          </p>
          {onEdit ? (
            <button className="btn btn--sm btn--pill" onClick={() => onEdit(a)}>
              Fix it
            </button>
          ) : links ? (
            p?.source.recordUrl && (
              <a className="link small" href={p.source.recordUrl} target="_blank" rel="noreferrer">
                Fix it in Notion
              </a>
            )
          ) : (
            <a className="link small" href="#/accounts">
              Fix it in Accounts
            </a>
          )}
        </div>
      )}
      {p?.profitTarget && a.targetProgress !== null ? (
        <div className="account__limit">
          <span className="account__limit-label">
            Profit target <span className="num">{pct(Math.max(0, a.netPct))} of {pct(p.profitTarget)}</span>
          </span>
          <div className="goal__bar account__target" role="meter" aria-label="Profit target" aria-valuemin={0} aria-valuemax={p.profitTarget} aria-valuenow={a.netPct}>
            <span style={{ width: clamp(a.targetProgress ?? 0) }} />
          </div>
        </div>
      ) : null}
      {p?.minTradingDays ? (
        <div className="account__limit">
          <span className="account__limit-label">
            Trading days <span className="num">{a.tradingDays} of {p.minTradingDays}</span>
          </span>
          <div className="goal__bar account__target" role="meter" aria-label="Trading days" aria-valuemin={0} aria-valuemax={p.minTradingDays} aria-valuenow={a.tradingDays}>
            <span style={{ width: clamp(a.daysProgress ?? 0) }} />
          </div>
        </div>
      ) : null}
      {p?.consistencyRule ? (
        <p className="goal__help">
          Consistency{' '}
          {a.bestDayShare === null ? (
            <span className="muted">· best day may be up to {pct(p.consistencyRule)} of your profit</span>
          ) : (
            <span className={a.consistent ? 'num-gain' : 'num-loss'}>
              · best day is {pct(a.bestDayShare)} of profit (max {pct(p.consistencyRule)}){a.consistent ? '' : ' — spread your profit over more days'}
            </span>
          )}
        </p>
      ) : null}
      {a.daysLeft !== null && (
        <p className="goal__help">
          {a.daysLeft >= 0 ? `${a.daysLeft} day${a.daysLeft === 1 ? '' : 's'} left to reach the target` : <span className="num-loss">Deadline passed {-a.daysLeft} day{a.daysLeft === -1 ? '' : 's'} ago</span>}
        </p>
      )}
      <LimitBar label={/static/i.test(p?.drawdownType ?? '') ? 'Max drawdown (from start)' : 'Max drawdown (from peak)'} used={a.drawdownUsed} value={a.drawdownPct} limit={p?.maxDrawdown ?? null} />
      <LimitBar label="Today's loss" used={a.dailyUsed} value={Math.max(0, -a.todayPct)} limit={p?.dailyLossLimit ?? null} />
      <LimitBar label="Trades today" used={a.tradesUsed} value={a.todayTrades} limit={p?.maxTradesPerDay ?? null} unit="" />
      {rules.length > 0 && <p className="goal__help">{rules.join(' · ')}</p>}
      {p?.otherRules?.length ? (
        <ul className="account__rules">
          {p.otherRules.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : null}
      {(a.oversized > 0 || a.offSession > 0) && (
        <p className="goal__help">
          <span className="num-loss">
            Today: {[a.oversized && `${a.oversized} ${a.oversized === 1 ? 'trade' : 'trades'} over max risk`, a.offSession && `${a.offSession} outside your sessions`].filter(Boolean).join(' · ')}
          </span>
        </p>
      )}
      {!p && <p className="goal__help">No target or limits set</p>}
      {links && (
        <footer className="account__links">
          <a className="link small" href={journalLink({ dims: { account: a.name } })}>
            Trades in the Journal
          </a>
          {onEdit && (
            <button className="link small" onClick={() => onEdit(a)}>
              {p ? 'Edit' : 'Add to Notion'}
            </button>
          )}
          {onRemove && (
            <button className="link small account__remove" onClick={() => onRemove(a)}>
              Remove
            </button>
          )}
        </footer>
      )}
    </article>
  );
}

/** Every account's progress to target and against its loss limits, plus all accounts combined. */
export function AccountsPanel({
  trades,
  repo,
  today,
  links,
  onEdit,
  onRemove,
  actions,
}: {
  trades: StandardTrade[];
  repo: AccountRepository;
  today: string;
  /** On the Accounts page: a Journal link (and edit, when Notion is writable) on each card. */
  links?: boolean;
  onEdit?: (a: AccountProgress) => void;
  /** On the Accounts page: remove an account (its Notion page to the trash, then hidden here). */
  onRemove?: (a: AccountProgress) => void;
  actions?: React.ReactNode;
}) {
  const [profiles, setProfiles] = useState<AccountProfile[]>([]);
  const [hidden, setHiddenSet] = useState(() => hiddenAccounts());
  useEffect(() => void repo.list().then(setProfiles), [repo]);
  const every = allAccounts(profiles, trades, today);
  const accounts = every.filter((a) => !isHidden(a.name, hidden));
  const removed = every.filter((a) => isHidden(a.name, hidden));
  const showAgain = () => {
    for (const a of removed) setHidden(a.name, false);
    setHiddenSet(hiddenAccounts());
  };
  if (accounts.length === 0)
    return links ? (
      <p className="panel panel__body muted">
        No accounts yet. Fill in the Account on your trades, or add one here.{' '}
        {removed.length > 0 && <button className="link small" onClick={showAgain}>Show {removed.length} removed</button>}
      </p>
    ) : null;
  const sized = accounts.filter((a) => a.profile?.startingBalance);
  const balance = sized.reduce((s, a) => s + a.profile!.startingBalance!, 0);
  const net = sized.reduce((s, a) => s + (a.netAmount ?? 0), 0);
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Accounts</h2>
          <p className="section-sub">
            {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}
            {sized.length > 0 && (
              <>
                {' '}
                · combined <span className={`num ${signTone(net)}`}>{fmtAmount(net)}</span> on <span className="num">{fmtAmount(balance).replace('+', '')}</span> starting balance (
                <span className={`num ${signTone(net)}`}>{fmtPct((net / balance) * 100)}</span>)
              </>
            )}
          </p>
        </div>
        {actions}
      </header>
      <div className="goal-grid">
        {accounts.map((a) => (
          <AccountCard key={a.name} a={a} links={links} onEdit={onEdit} onRemove={onRemove} />
        ))}
      </div>
      {links && removed.length > 0 && (
        <p className="panel__foot muted small">
          {removed.length} removed ({removed.map((a) => a.name).join(', ')}).{' '}
          <button className="link small" onClick={showAgain}>
            Show again
          </button>
        </p>
      )}
      {accounts.some((a) => !a.profile) && (
        <p className="panel__foot muted small">Add an account to the Accounts database in Notion (same name as in your journal) to track its profit target and loss limits.</p>
      )}
    </section>
  );
}
