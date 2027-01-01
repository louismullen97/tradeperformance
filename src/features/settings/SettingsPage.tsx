import { DatabaseCard } from './DatabaseCard';
import { AccountCard } from './AccountCard';
import { useCallback, useEffect, useState } from 'react';
import { setExcluded } from '../../domain/centre/settings';
import type { TradeRepository } from '../../domain/trades/repository';
import type { StandardTrade } from '../../domain/trades/types';
import { PageHeader } from '../../ui/PageHeader';
import { ruleReminderOn, setRuleReminder } from '../forecast/ForecastDialog';
import { celebrateOn, countUpOn, motionOn, setMotionPref } from '../../ui/motion';
import { NotionEmbedsCard } from '../centre/NotionEmbedsCard';
import { logsToTradelens, setLogsToTradelens } from '../../domain/trades/writeback';
import { TradingCentreCard } from '../centre/TradingCentreCard';
import type { ImportServices } from '../import-wizard/useImportWizard';

/** Notion connection, detected databases, imported journals, widgets and sign-out in one place. */
/** Settings and Accounts share one header: accounts are set up once, then followed on the Dashboard. */
export const SETTINGS_TABS = [
  { key: 'general', label: 'General', href: '#/settings' },
  { key: 'tags', label: 'Tags', href: '#/settings/tags' },
  { key: 'accounts', label: 'Accounts', href: '#/accounts' },
];

export function SettingsPage({ services, trades: repo, live, account }: { services: ImportServices; trades: TradeRepository; live: boolean; account?: { email: string | null; owner: boolean } }) {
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
  // Set before first paint by index.html; this keeps it in step.
  const [theme, setTheme] = useState(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  const pickTheme = (t: 'light' | 'dark') => {
    setTheme(t);
    if (t === 'dark') document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    try {
      localStorage.setItem('tradelens.theme', t);
    } catch {
      // Private mode: it still applies until the page is closed.
    }
  };
  const [logLocal, setLogLocal] = useState(logsToTradelens);
  const [reminder, setReminder] = useState(ruleReminderOn);
  const [motion, setMotion] = useState(() => ({ motion: motionOn(), countUp: countUpOn(), celebrate: celebrateOn() }));
  const pickMotion = (key: 'motion' | 'countUp' | 'celebrate', on: boolean) => {
    setMotionPref(key, on);
    setMotion((m) => ({ ...m, [key]: on }));
  };
  const signOut = async () => {
    await fetch('/api/logout', { method: 'POST' }).catch(() => {});
    location.assign('/login');
  };

  return (
    <div className="page">
      <PageHeader
        title="Settings"
        tabs={SETTINGS_TABS}
        activeTab="general"
        description="Light or dark, your Notion connection, the databases Tradelens reads and the widgets you can embed in Notion."
        actions={
          live || account ? (
            <button className="btn btn--ghost" onClick={() => void signOut()}>
              Sign out
            </button>
          ) : undefined
        }
      />

      <section className="panel">
        <header className="panel__head">
          <h2 className="section-title">Appearance</h2>
          <div className="segmented" role="radiogroup" aria-label="Appearance">
            {(['light', 'dark'] as const).map((t) => (
              <button key={t} role="radio" aria-checked={theme === t} className={theme === t ? 'is-active' : ''} onClick={() => pickTheme(t)}>
                {t === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
        </header>
      </section>

      {(
        [
          ['motion', 'Animations', 'Buttons that bounce and pulse when saved, sliding tabs, rows that glide when sorted.'],
          ['countUp', 'Count up numbers', 'A figure counts up to its new value when it changes, e.g. after a trade closes.'],
          ['celebrate', 'Celebrations', 'A tick and burst when you finish a weekly review, with a short vibration on Android phones (iPhones don\'t let websites vibrate).'],
        ] as const
      ).map(([key, title, sub]) => (
        <section key={key} className="panel">
          <header className="panel__head">
            <div>
              <h2 className="section-title">{title}</h2>
              <p className="small muted">{sub}</p>
            </div>
            <div className="segmented" role="radiogroup" aria-label={title}>
              {[true, false].map((on) => (
                <button key={String(on)} role="radio" aria-checked={motion[key] === on} className={motion[key] === on ? 'is-active' : ''} onClick={() => pickMotion(key, on)} disabled={key === 'countUp' && !motion.motion}>
                  {on ? 'On' : 'Off'}
                </button>
              ))}
            </div>
          </header>
        </section>
      ))}

      <section className="panel">
        <header className="panel__head">
          <div>
            <h2 className="section-title">Trading plan checklist in forecasts</h2>
            <p className="small muted">Tick boxes on each pair you forecast: your main rules, then the criteria of each setup you pick.</p>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Trading plan checklist in forecasts">
            {[true, false].map((on) => (
              <button key={String(on)} role="radio" aria-checked={reminder === on} className={reminder === on ? 'is-active' : ''} onClick={() => (setRuleReminder(on), setReminder(on))}>
                {on ? 'On' : 'Off'}
              </button>
            ))}
          </div>
        </header>
      </section>

      {live ? (
        <section className="panel">
          <header className="panel__head">
            <div>
              <h2 className="section-title">Log new trades to</h2>
              <p className="small muted">Taurus keeps them here with their photos and notes, next to your Notion trades. Trades already in Notion stay there.</p>
            </div>
            <div className="segmented" role="radiogroup" aria-label="Log new trades to">
              {[false, true].map((on) => (
                <button key={String(on)} role="radio" aria-checked={logLocal === on} className={logLocal === on ? 'is-active' : ''} onClick={() => (setLogsToTradelens(on), setLogLocal(on))}>
                  {on ? 'Taurus' : 'Notion'}
                </button>
              ))}
            </div>
          </header>
        </section>
      ) : null}

      <TradingCentreCard services={services} onOpenWizard={() => (location.hash = '#/imports')} />

      {account && <AccountCard email={account.email} owner={account.owner} />}
      {live && <DatabaseCard />}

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
