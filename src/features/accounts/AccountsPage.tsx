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
import { setHidden } from '../../domain/accounts/hidden';
import type { AccountProgress } from '../../domain/accounts/accounts';
import { trashPage } from '../../sources/http/reviewPublisher';
import { plainError } from '../../domain/plainError';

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
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void repo.list().then(setTrades), [repo]);
  const datasetId = centreTarget('accounts');
  const canEdit = !!send && !!datasetId;
  if (!trades) return null;

  const remove = async (a: AccountProgress) => {
    const page = a.profile?.source.kind === 'notion' && send ? a.profile : null;
    const msg = page
      ? `Remove ${a.name}? Its page in your Accounts database moves to Notion's trash (restorable for 30 days). Trades tagged ${a.name} keep their tag.`
      : `Remove ${a.name} from Tradelens? Trades tagged ${a.name} keep their tag; the account just stops being listed. You can show it again at the bottom of this page.`;
    if (!window.confirm(msg)) return;
    setError(null);
    try {
      if (page) {
        await trashPage('/api/notion', page.source.datasetId, page.source.recordId);
        await accounts.replaceDataset(page.source.datasetId, (await accounts.list()).filter((p) => p.source.datasetId === page.source.datasetId && p.source.recordId !== page.source.recordId));
      }
      setHidden(a.name, true);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(plainError(e, `Couldn't remove ${a.name}.`));
    }
  };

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
      {error && <p className="panel panel__body num-loss" role="alert">{error}</p>}
      <AccountsPanel key={version} onRemove={(a) => void remove(a)} trades={trades} repo={accounts} today={todayIso()} links onEdit={canEdit ? (a) => setEditing({ profile: a.profile, name: a.name }) : undefined} />
      {canEdit && (
        <AccountDialog target={editing} datasetId={datasetId} connector={services.connector} mappings={services.mappings} send={send} onClose={() => setEditing(null)} onSaved={onSaved} />
      )}
    </div>
  );
}
