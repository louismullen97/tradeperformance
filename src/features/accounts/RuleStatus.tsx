import { useEffect, useState } from 'react';
import { allAccounts, watchedAccounts, type AccountRepository } from '../../domain/accounts/accounts';
import type { TradeRepository } from '../../domain/trades/repository';

type Watched = ReturnType<typeof watchedAccounts>;

/** Top-bar line for the account closest to a limit: "FTMO 100k · 0.8% of 4% daily loss · 2 of 3 trades". */
export function RuleStatus({ trades, accounts }: { trades: TradeRepository; accounts: AccountRepository }) {
  const [watched, setWatched] = useState<Watched>([]);
  useEffect(() => {
    void Promise.all([accounts.list(), trades.list()]).then(([profiles, all]) => setWatched(watchedAccounts(allAccounts(profiles, all, new Date().toLocaleDateString('en-CA')))));
  }, [trades, accounts]);
  const a = watched[0];
  if (!a) return null;
  const more = watched.length - 1;
  const label = a.status.level === 'breached' ? 'Rule broken' : a.status.level === 'warning' ? 'Near a limit' : 'Within limits';
  return (
    <a className={`rule-pill rule-pill--${a.status.level}`} href="#/accounts" title={`${label}${more ? `. ${more} more ${more === 1 ? 'account' : 'accounts'} on the Accounts page` : ''}`}>
      <span className="rule-pill__dot" aria-hidden="true" />
      <span className="rule-pill__name">{a.name}</span>
      <span className="rule-pill__parts">{a.status.parts.join(' · ') || label}</span>
      <span className="sr-only"> ({label})</span>
      {more > 0 && <span className="rule-pill__more">+{more}</span>}
    </a>
  );
}
