import { Fragment, useEffect, useState } from 'react';
import { LocalStorageGoalRepository } from '../domain/goals/goals';
import { ImportWizard } from '../features/import-wizard/ImportWizard';
import type { ImportServices } from '../features/import-wizard/useImportWizard';
import { JournalPage } from '../features/journal/JournalPage';
import { MissedTradesPage } from '../features/missed/MissedTradesPage';
import { OverviewPage } from '../features/overview/OverviewPage';
import { DimensionPerformance } from '../features/performance/DimensionPerformance';
import { PerformanceOverview } from '../features/performance/PerformanceOverview';
import { PsychologyPage } from '../features/psychology/PsychologyPage';
import { ReviewPage, type ReviewTab } from '../features/review/ReviewPage';
import type { DailyRepository, PlanRepository } from '../domain/review/daily';
import type { PerformanceSub } from '../features/performance/PerformanceTabs';
import type { ConnectionStatus } from '../sources/http/httpConnector';
import type { FlowRepository } from '../domain/flow/flow';
import type { TradeRepository } from '../domain/trades/repository';
import type { TradeSync } from '../domain/trades/writeback';
import type { AccountRepository } from '../domain/accounts/accounts';
import { FlowZonePage } from '../features/psychology/FlowZonePage';
import { TagsPerformance } from '../features/performance/TagsPerformance';
import { EdgePage } from '../features/performance/EdgePage';
import { StrategyPage } from '../features/strategy/StrategyPage';
import { AppShell, type View } from './AppShell';
import { ModeBanner } from './ModeBanner';
import { TestSiteBanner } from './TestSiteBanner';

interface Route {
  view: View;
  sub: PerformanceSub;
  period: ReviewTab;
  /** Daily review date (#/review/day/2026-11-24). */
  date?: string;
  psych: 'overview' | 'flow';
  /** Strategy page setup key (#/strategy/3%20touch). */
  setup?: string;
}

const VIEWS: View[] = ['overview', 'journal', 'performance', 'strategy', 'review', 'psychology', 'missed', 'imports'];

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function routeFromHash(fallback: View): Route {
  const [head, sub, extra] = location.hash.replace(/^#\/?/, '').split('/');
  const view = (head === 'analysis' ? 'performance' : VIEWS.find((v) => v === head)) ?? fallback;
  return {
    view,
    sub: sub === 'setup' || sub === 'timeframe' || sub === 'tags' || sub === 'edge' ? sub : 'overview',
    psych: sub === 'flow' ? 'flow' : 'overview',
    period: sub === 'day' || sub === 'week' || sub === 'quarter' ? sub : 'month',
    date: sub === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(extra ?? '') ? extra : undefined,
    setup: view === 'strategy' && sub ? safeDecode(sub) : undefined,
  };
}

const SUB_LABEL: Record<string, string> = { setup: 'Setup', timeframe: 'Timeframe', tags: 'Tags', edge: 'Edge', flow: 'Flow Zone', day: 'Daily', week: 'Weekly', month: 'Monthly', quarter: 'Quarterly' };

const goals = new LocalStorageGoalRepository();

/** Fired after a background sync brought in fresh data from Notion. */
export const NOTION_SYNCED = 'tradelens:notion-synced';

/** True while the user is typing or has a dialog open, so the page shouldn't be swapped under them. */
const busy = () => document.querySelector('dialog[open]') !== null || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName ?? '');

export function App({
  services,
  accounts,
  trades,
  tradeSync,
  flow,
  daily,
  plans,
  status,
  demo,
  hasTrades,
}: {
  services: ImportServices;
  accounts: AccountRepository;
  trades: TradeRepository;
  tradeSync: TradeSync;
  flow: FlowRepository;
  daily: DailyRepository;
  plans: PlanRepository;
  status: ConnectionStatus;
  demo: boolean;
  hasTrades: boolean;
}) {
  const fallback: View = hasTrades ? 'overview' : 'imports';
  const [route, setRoute] = useState<Route>(() => routeFromHash(fallback));

  useEffect(() => {
    const onHash = () => {
      setRoute(routeFromHash(fallback));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [fallback]);

  // Re-mount the page after a background sync so it re-reads the fresh data.
  const [dataVersion, setDataVersion] = useState(0);
  const [freshData, setFreshData] = useState(false);
  useEffect(() => {
    const onSynced = () => (busy() ? setFreshData(true) : setDataVersion((v) => v + 1));
    window.addEventListener(NOTION_SYNCED, onSynced);
    return () => window.removeEventListener(NOTION_SYNCED, onSynced);
  }, []);
  const showFresh = () => {
    setFreshData(false);
    setDataVersion((v) => v + 1);
  };

  const { view, sub, period, psych, date, setup } = route;
  const crumb =
    view === 'performance' && sub !== 'overview' ? SUB_LABEL[sub] : view === 'review' ? SUB_LABEL[period] : view === 'psychology' && psych === 'flow' ? SUB_LABEL.flow : undefined;
  return (
    <AppShell
      view={view}
      sub={crumb}
      connection={{
        live: !demo,
        title: demo ? 'Notion · Demo workspace' : `Notion · ${status.workspace ?? 'Connected'}`,
        subtitle: demo ? 'Demo data' : 'Live',
      }}
    >
      <TestSiteBanner />
      {freshData && (
        <p className="mode-banner" role="status">
          New data from Notion.{' '}
          <button className="btn btn--ghost btn--sm" onClick={showFresh}>
            Show it
          </button>
        </p>
      )}
      <Fragment key={dataVersion}>
        {view === 'imports' && demo && <ModeBanner status={status} />}
        {view === 'overview' && <OverviewPage trades={trades} goals={goals} plans={plans} accounts={accounts} />}
        {view === 'journal' && <JournalPage trades={trades} quickLog={demo ? undefined : { sync: tradeSync, connector: services.connector }} />}
        {view === 'performance' && sub === 'overview' && <PerformanceOverview trades={trades} />}
        {view === 'performance' && (sub === 'setup' || sub === 'timeframe') && <DimensionPerformance key={sub} trades={trades} sub={sub} />}
        {view === 'performance' && sub === 'tags' && <TagsPerformance trades={trades} />}
        {view === 'performance' && sub === 'edge' && <EdgePage trades={trades} />}
        {view === 'strategy' && <StrategyPage trades={trades} setup={setup} plans={plans} />}
        {view === 'review' && (
          <ReviewPage key={period} trades={trades} period={period} date={date} flow={flow} daily={daily} plans={plans} publishing={{ live: !demo, connector: services.connector, apiBase: '/api/notion', sync: tradeSync }} />
        )}
        {view === 'psychology' && psych === 'overview' && <PsychologyPage trades={trades} flow={flow} />}
        {view === 'psychology' && psych === 'flow' && <FlowZonePage trades={trades} flow={flow} />}
        {view === 'missed' && <MissedTradesPage trades={trades} />}
        {view === 'imports' && <ImportWizard services={services} />}
      </Fragment>
    </AppShell>
  );
}
