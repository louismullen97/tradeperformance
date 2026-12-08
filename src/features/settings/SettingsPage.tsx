import { useCallback, useEffect, useState } from 'react';
import { setExcluded } from '../../domain/centre/settings';
import type { TradeRepository } from '../../domain/trades/repository';
import type { StandardTrade } from '../../domain/trades/types';
import { PageHeader } from '../../ui/PageHeader';
import { NotionEmbedsCard } from '../centre/NotionEmbedsCard';
import { TradingCentreCard } from '../centre/TradingCentreCard';
import type { ImportServices } from '../import-wizard/useImportWizard';

/** Notion connection, detected databases, imported journals, widgets and sign-out in one place. */
export function SettingsPage({ services, trades: repo, live }: { services: ImportServices; trades: TradeRepository; live: boolean }) {
  const [trades, setTrades] = useState<StandardTrade[]>([]);
  const reload = useCallback(() => void repo.list().then(setTrades), [repo]);
  useEffect(reload, [reload]);

  const datasets = [...new Map(trades.map((t) => [t.source.datasetId, t.source])).values()];
  const removeDataset = async (datasetId: string, name: string, count: number) => {
    if (!window.confirm(`Remove ${count} trades imported from “${name}”? Trading Centre syncs will skip it until you switch it back on. Your Notion data isn't affected.`)) return;
    setExcluded(datasetId, true);
    await repo.removeDataset(datasetId);
    reload();
  };
  const signOut = async () => {
    await fetch('/api/logout', { method: 'POST' }).catch(() => {});
    location.reload();
  };

  return (
    <div className="page">
      <PageHeader
        title="Settings"
        description="Your Notion connection, the databases Tradelens reads and the widgets you can embed in Notion."
        actions={
          live ? (
            <button className="btn btn--ghost" onClick={() => void signOut()}>
              Sign out
            </button>
          ) : undefined
        }
      />

      <TradingCentreCard services={services} onOpenWizard={() => (location.hash = '#/imports')} />

      {datasets.length > 0 && (
        <section className="panel">
          <header className="panel__head">
            <h2 className="section-title">Imported journals</h2>
            <a className="btn btn--xs" href="#/imports">
              Import another database
            </a>
          </header>
          <ul className="source-list">
            {datasets.map((d) => {
              const mine = trades.filter((t) => t.source.datasetId === d.datasetId);
              const last = mine.reduce((a, t) => (t.source.importedAt > a ? t.source.importedAt : a), '');
              return (
                <li key={d.datasetId}>
                  <span className="source-mark source-mark--sm" aria-hidden="true">
                    N
                  </span>
                  <div className="source-list__main">
                    <strong>{d.datasetName}</strong>
                    <span className="muted">
                      {mine.length} trades · last imported {last ? new Date(last).toLocaleString() : '—'}
                    </span>
                  </div>
                  <button className="btn btn--xs btn--ghost" onClick={() => void removeDataset(d.datasetId, d.datasetName, mine.length)}>
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {services.connector.kind === 'notion' && live && <NotionEmbedsCard />}
    </div>
  );
}
