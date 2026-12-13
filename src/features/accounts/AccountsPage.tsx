import { useEffect, useState } from 'react';
import type { AccountProfile, AccountRepository } from '../../domain/accounts/accounts';
import { centreTarget } from '../../domain/centre/settings';
import type { TradeRepository } from '../../domain/trades/repository';
import type { StandardTrade } from '../../domain/trades/types';
import type { UpdateTradeRequest } from '../../domain/trades/writeback';
import { PageHeader } from '../../ui/PageHeader';
import { SETTINGS_TABS } from '../settings/SettingsPage';
import type { ImportServices } from '../import-wizard/useImportWizard';
import { AccountDialog } from './AccountDialog';
import { AccountsPanel } from './AccountsPanel';

const todayIso = () => new Date().toLocaleDateString('en-CA');

/** Every account's progress, with add/edit written to the Accounts database in Notion. */
export function AccountsPage({
  trades: repo,
  accounts,
  services,
  send,
  onSaved,
}: {
  trades: TradeRepository;
  accounts: AccountRepository;
  services: ImportServices;
  /** Null in demo mode: accounts are read-only. */
  send: ((req: UpdateTradeRequest) => Promise<unknown>) | null;
  /** Pull the saved account back from Notion. */
  onSaved: () => void;
}) {
  const [trades, setTrades] = useState<StandardTrade[] | null>(null);
  const [editing, setEditing] = useState<{ profile: AccountProfile | null; name: string } | null>(null);
  useEffect(() => void repo.list().then(setTrades), [repo]);
  const datasetId = centreTarget('accounts');
  const canEdit = !!send && !!datasetId;
  if (!trades) return null;

  const add = canEdit ? (
    <button className="btn btn--primary" onClick={() => setEditing({ profile: null, name: '' })}>
      Add account
    </button>
  ) : undefined;
  return (
    <div className="page">
      <PageHeader
        title="Settings"
        tabs={SETTINGS_TABS}
        activeTab="accounts"
        description={
          canEdit
            ? 'Progress to target and against loss limits for each account. Changes are saved to your Accounts database in Notion.'
            : 'Progress to target and against loss limits for each account. Connect an Accounts database on the General tab to add and edit accounts here.'
        }
        actions={add}
      />
      <AccountsPanel trades={trades} repo={accounts} today={todayIso()} links onEdit={canEdit ? (a) => setEditing({ profile: a.profile, name: a.name }) : undefined} />
      {canEdit && (
        <AccountDialog target={editing} datasetId={datasetId} connector={services.connector} mappings={services.mappings} send={send} onClose={() => setEditing(null)} onSaved={onSaved} />
      )}
    </div>
  );
}
