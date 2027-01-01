import { UndoToast } from '../ui/UndoToast';
import { Icon, Spinner } from '../ui/primitives';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadCentre } from '../domain/centre/settings';
import type { AutoSyncResult, SyncRow } from '../domain/centre/sync';
import { FirstRun, type FirstRunState } from './FirstRun';
import { summarise } from '../domain/trades/summary';
import { plainError } from '../domain/plainError';
import { ImportWizard } from '../features/import-wizard/ImportWizard';
import type { ImportServices } from '../features/import-wizard/useImportWizard';
import { JournalPage } from '../features/journal/JournalPage';
import { QuickLogDialog } from '../features/journal/QuickLogDialog';
import { MissedTradesPage } from '../features/missed/MissedTradesPage';
import { OverviewPage } from '../features/overview/OverviewPage';
import { PerformanceOverview } from '../features/performance/PerformanceOverview';
import { PsychologyPage } from '../features/psychology/PsychologyPage';
import { ReviewPage, type ReviewTab } from '../features/review/ReviewPage';
import type { DailyRepository, PlanRepository } from '../domain/review/daily';
import { analysedView, selectionKey, setAnalyseCounts, useAnalyseMode, type PerformanceSub } from '../features/performance/PerformanceTabs';
import type { ConnectionStatus } from '../sources/http/httpConnector';
import type { FlowRepository } from '../domain/flow/flow';
import type { TradeRepository } from '../domain/trades/repository';
import { LOCAL_JOURNAL, logsToTradelens, type TradeSync } from '../domain/trades/writeback';
import type { AccountRepository } from '../domain/accounts/accounts';
import { FlowZonePage } from '../features/psychology/FlowZonePage';
import { TagsPerformance } from '../features/performance/TagsPerformance';
import { StrategyPage } from '../features/strategy/StrategyPage';
import { isMainRules, setupKey } from '../domain/analytics/strategy';
import { TradingPlanPage } from '../features/plan/TradingPlanPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { TagsSettings } from '../features/settings/TagsSettings';
import { AccountsPage } from '../features/accounts/AccountsPage';
import { MomentDialog } from '../features/moments/MomentDialog';
import { LabPage } from '../features/lab/LabPage';
import { ProjectPage } from '../features/lab/ProjectPage';
import { LessonsContext } from '../features/lab/saveLesson';
import type { PageStore } from '../sources/http/pages';
import type { ClipStore } from '../sources/http/clips';
import { ClipsProvider, useClips } from '../features/clips/ClipsProvider';
import type { Lesson } from '../domain/lessons/lessons';
import type { StrategyTest } from '../domain/tests/tests';
import { ForecastDialog, type ForecastAccess } from '../features/forecast/ForecastDialog';
import { localForecasts, notionForecasts } from '../sources/http/forecasts';
import type { LocalStorageRows, PlaybookRepository } from '../domain/centre/playbook';
import { momentDay, type Moment } from '../domain/moments/moments';
import type { StandardTrade, TradeFieldValue } from '../domain/trades/types';
import { saveMoment } from '../features/moments/saveMoment';
import type { UpdateTradeRequest } from '../domain/trades/writeback';
import { AppShell, type SyncStatus, type View } from './AppShell';
import { ModeBanner } from './ModeBanner';
import { TestSiteBanner } from './TestSiteBanner';
import { backtestOnly, missedOnly, takenOnly } from '../domain/trades/status';
import { dedupeTrades } from '../domain/trades/dedupe';

interface Route {
  view: View;
  sub: PerformanceSub;
  period: ReviewTab;
  /** Daily review date (#/review/day/2026-11-24). */
  date?: string;
  psych: 'overview' | 'flow';
  /** Strategy page setup key (#/strategy/3%20touch). */
  setup?: string;
  /** Lab project (#/lab/project/<database id>[/journal]). */
  project?: { id: string; tab: 'performance' | 'journal' };
}

const VIEWS: View[] = ['overview', 'journal', 'performance', 'strategy', 'plan', 'review', 'psychology', 'missed', 'lab', 'imports', 'accounts', 'settings'];

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function routeFromHash(fallback: View): Route {
  const [head, sub, extra] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/');
  // Old links: Performance › Setup is now Analyse › Setups; Timeframe is a grouping on the Overview.
  const view = (head === 'analysis' ? 'performance' : head === 'performance' && sub === 'setup' ? 'strategy' : VIEWS.find((v) => v === head)) ?? fallback;
  return {
    view,
    sub: sub === 'tags' ? sub : 'overview',
    psych: sub === 'flow' ? 'flow' : 'overview',
    period: sub === 'month' || sub === 'week' || sub === 'quarter' || sub === 'year' ? sub : 'day',
    date: sub === 'day' && /^\d{4}-\d{2}-\d{2}$/.test(extra ?? '') ? extra : undefined,
    setup: (head === 'strategy' || head === 'plan') && sub ? safeDecode(sub) : undefined,
    project: head === 'lab' && sub === 'project' && extra ? { id: safeDecode(extra), tab: location.hash.split('?')[0].endsWith('/journal') ? 'journal' : 'performance' } : undefined,
  };
}

const SUB_LABEL: Record<string, string> = { tags: 'Tags', flow: 'Flow', day: 'Daily', week: 'Weekly', month: 'Monthly', quarter: 'Quarterly', year: 'Yearly' };


/** Fired after a background sync brought in fresh data from Notion. */
export const NOTION_SYNCED = 'tradelens:notion-synced';

/** True while the user is typing or has a dialog open, so the page shouldn't be swapped under them. */
// An open trade in the journal counts too: redrawing would close it and jump to the top.
const busy = () => document.querySelector('dialog[open], .trade-view') !== null || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName ?? '');

/** Set in a window opened by the forecast's Pop out: the day it shows. */
const POPPED_FORECAST = /^\d{4}-\d{2}-\d{2}$/.test(new URLSearchParams(location.search).get('forecast') ?? '') ? new URLSearchParams(location.search).get('forecast')! : null;
function popOutForecast(date: string) {
  const q = new URLSearchParams(location.search);
  q.set('forecast', date);
  window.open(`${location.pathname}?${q}#/`, `tradelens-forecast-${date}`, 'popup,width=640,height=900');
}

export function App({
  services,
  accounts,
  trades,
  tradeSync,
  flow,
  daily,
  plans,
  moments,
  lessons,
  pages,
  clips,
  tests,
  playbook,
  status,
  demo,
  account,
  hasTrades: hadTrades,
  onSync,
  sendEdit,
}: {
  services: ImportServices;
  accounts: AccountRepository;
  trades: TradeRepository;
  tradeSync: TradeSync;
  flow: FlowRepository;
  daily: DailyRepository;
  plans: PlanRepository;
  moments: LocalStorageRows<Moment>;
  lessons: LocalStorageRows<Lesson>;
  /** Lab pages and lessons saved in Tradelens. */
  pages: PageStore;
  clips: ClipStore;
  tests: LocalStorageRows<StrategyTest>;
  playbook?: PlaybookRepository;
  status: ConnectionStatus;
  demo: boolean;
  /** Who is signed in; a tester's account (not the owner) has no Notion and imports CSV files. */
  account?: { id: string; owner: boolean; email: string | null };
  hasTrades: boolean;
  /** Pull fresh data from Notion; `force` skips the "synced recently" check. */
  onSync?: (force: boolean, onProgress?: (rows: SyncRow[]) => void) => Promise<AutoSyncResult>;
  /** Write a page to a Notion database (absent in demo mode). */
  sendEdit?: (req: UpdateTradeRequest) => Promise<unknown>;
}) {
  const member = !!account && !account.owner;
  // Set again after a sync, so a first sync shows Log trade and the Dashboard without a reload.
  const [hasTrades, setHasTrades] = useState(hadTrades);
  // Testers log into their account (no Notion), even before importing anything.
  const canLog = member || (!demo && hasTrades);
  const listTrades = useCallback(() => trades.list(), [trades]);
  const [firstRun, setFirstRun] = useState<FirstRunState | null>(null);
  const fallback: View = hasTrades ? 'overview' : 'settings';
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
  const [sync, setSync] = useState<{ state: SyncStatus['state']; message?: string; lastSync?: string }>(() => ({ state: 'idle', lastSync: loadCentre().lastSync }));
  const [unsent, setUnsent] = useState(() => tradeSync.pending().length);
  const [tradesVersion, setTradesVersion] = useState(0); // a trade logged, edited or deleted: Overview re-reads
  useEffect(() => tradeSync.subscribe(() => (setUnsent(tradeSync.pending().length), setTradesVersion((v) => v + 1))), [tradeSync]);
  const runSync = useCallback(
    async (force: boolean) => {
      if (!onSync) return;
      setSync((s) => ({ ...s, state: 'syncing' }));
      // The very first sync is shown database by database; later ones stay in the sidebar.
      const first = !loadCentre().lastSync;
      if (first) setFirstRun({ rows: [] });
      try {
        const r = await onSync(force, first ? (rows) => setFirstRun({ rows }) : undefined);
        if (r === 'synced') {
          const all = await trades.list();
          setHasTrades(all.length > 0);
          const taken = takenOnly(all);
          const s = summarise(taken);
          if (first) setFirstRun((f) => f && { ...f, done: { trades: taken.length, netR: s.netR, winRate: s.winRate } });
          window.dispatchEvent(new Event(NOTION_SYNCED));
        } else if (first) setFirstRun(null);
        setSync({ state: 'idle', lastSync: loadCentre().lastSync, message: r === 'nothing_found' ? 'no Trading Centre databases found' : undefined });
      } catch (e) {
        if (first) setFirstRun(null);
        setSync((s) => ({ ...s, state: 'error', message: plainError(e, "Couldn't reach Notion.") }));
      }
    },
    [onSync, trades],
  );
  // Keep Tradelens in step with Notion without a manual sync.
  useEffect(() => void runSync(false), [runSync]);
  // A tab left open (laptop) also picks up what another device saved: re-sync on coming back, at most every 5 minutes.
  useEffect(() => {
    const back = () => document.visibilityState === 'visible' && void runSync(false);
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [runSync]);
  // A tab left open overnight (phones keep it): redraw the page once your own calendar day turns over,
  // so Today starts empty in the morning. Waits while you're typing or have a window open.
  useEffect(() => {
    let day = new Date().toLocaleDateString('en-CA');
    const check = () => {
      const now = new Date().toLocaleDateString('en-CA');
      if (now === day || busy()) return;
      day = now;
      setDataVersion((v) => v + 1);
    };
    const id = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => (clearInterval(id), document.removeEventListener('visibilitychange', check));
  }, []);
  const showFresh = () => {
    setFreshData(false);
    setDataVersion((v) => v + 1);
  };

  // Log trade from anywhere: into the Notion journal with the latest trade first.
  const [journals, setJournals] = useState<{ id: string; name: string }[] | null>(null);
  const [localTrades, setLocalTrades] = useState<StandardTrade[] | undefined>();
  const [logPrefill, setLogPrefill] = useState<Record<string, TradeFieldValue> | undefined>();
  const [logPairs, setLogPairs] = useState<string[]>([]);
  const [logHistory, setLogHistory] = useState<{ trades: StandardTrade[]; plan: Record<string, string[]> }>({ trades: [], plan: {} });
  const openLog = async (prefill?: Record<string, TradeFieldValue>) => {
    // One at a time: a second trade can't start while the last one is still reaching Notion.
    if (logSave === 'saving') return;
    setLogPrefill(prefill);
    const [all, book] = await Promise.all([trades.list(), playbook?.list().catch(() => []) ?? []]);
    setLogHistory({ trades: all, plan: Object.fromEntries(book.filter((b) => !isMainRules(b)).map((b) => [setupKey(b.setup), b.planTags ?? []])) });
    setLogPairs([...new Set([...all].sort((a, b) => b.trade_date.localeCompare(a.trade_date)).map((t) => t.currency_pair).filter(Boolean))]);
    // Testers always, and you when Settings says so: the trade is saved in Tradelens, not Notion.
    const local = member || (!demo && logsToTradelens());
    setLocalTrades(local ? all : undefined);
    if (local) return setJournals([{ id: LOCAL_JOURNAL, name: 'Taurus journal' }]);
    if (!all.some((t) => t.source.kind === 'notion')) return void (location.hash = '#/settings');
    setJournals([...new Map([...all].sort((a, b) => b.trade_date.localeCompare(a.trade_date)).filter((t) => t.source.kind === 'notion').map((t) => [t.source.datasetId, { id: t.source.datasetId, name: t.source.datasetName }])).values()]);
  };

  // One Moment pop-out for the whole app; a new one keeps its draft until it's saved.
  const [moment, setMoment] = useState<{ open: boolean; current: Moment | null; day?: string; shown?: number }>({ open: false, current: null });
  const [newMoments, setNewMoments] = useState(0);
  const [suggest, setSuggest] = useState<{ pairs: string[]; setups: string[]; trades: StandardTrade[]; planned: { pair: string; setup: string | null }[]; mainRules: string[]; setupRules: Record<string, string[]> }>({ pairs: [], setups: [], trades: [], planned: [], mainRules: [], setupRules: {} });
  const momentServices = { repo: moments, sync: tradeSync, live: !demo };
  const logRef = useRef(openLog);
  logRef.current = openLog;
  const lessonServices = useMemo(() => ({ repo: lessons, pages, tests, sync: tradeSync, live: !demo, log: !canLog ? undefined : (p: Record<string, TradeFieldValue>) => void logRef.current(p) }), [lessons, pages, tests, tradeSync, demo, canLog]);
  // "Took it": the Moment waiting for its trade to be logged, so the two get linked.
  const [linkMoment, setLinkMoment] = useState<Moment | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const linkTrade = async (trade: StandardTrade, link: Moment | null) => {
    if (!link) return;
    const { id: _id, source: _s, ...draft } = link;
    try {
      await saveMoment({ ...draft, tradeId: trade.source.recordId }, link, momentServices);
    } catch (e) {
      setLinkError(plainError(e, "The trade was logged, but couldn't be linked to its Moment. Open the Moment to link it."));
    }
  };
  // Log trade saves behind the closed window: the header button shows it saving, then pulses green.
  const [logSave, setLogSave] = useState<'idle' | 'saving' | 'saved'>('idle');
  const onLogSaving = (saving: Promise<StandardTrade>) => {
    const link = linkMoment;
    setLogSave('saving');
    saving.then(
      async (t) => {
        await linkTrade(t, link);
        setHasTrades(true);
        setDataVersion((v) => v + 1);
        setLogSave('saved');
        setTimeout(() => setLogSave((s) => (s === 'saved' ? 'idle' : s)), 2200);
      },
      () => {
        // The window reopens with the trade still filled in and the reason shown.
        setLogSave('idle');
        setLinkMoment(link);
        void openLog();
      },
    );
  };
  // One Forecast pop-out, opened from the calendar's "+" on a day.
  const forecastStore = useMemo(() => (demo ? localForecasts() : notionForecasts('/api/notion', services.connector)), [demo, services.connector]);
  /** Pairs and setups to suggest: the day's forecast first, then your journal; setups also from the Playbook. */
  const loadSuggestions = (day = new Date().toLocaleDateString('en-CA')) =>
    void Promise.all([trades.list(), playbook?.list() ?? [], forecastStore.list(day, day, true).catch(() => [])]).then(([all, book, fc]) => {
      const recent = [...all].sort((a, b) => b.trade_date.localeCompare(a.trade_date));
      const fp = fc.flatMap((f) => f.pairs ?? []);
      const planned = fp.flatMap((p) => (p.setups.length ? p.setups : [null]).map((setup) => ({ pair: p.pair, setup })));
      setSuggest({
        pairs: [...new Set([...fp.map((p) => p.pair), ...recent.map((t) => t.currency_pair)])],
        setups: [...new Set([...fp.flatMap((p) => p.setups), ...recent.map((t) => t.setup), ...book.filter((b) => !isMainRules(b)).map((b) => b.setup)].filter(Boolean))],
        mainRules: book.find(isMainRules)?.planTags ?? [],
        setupRules: Object.fromEntries(book.filter((b) => !isMainRules(b) && b.setup && b.planTags.length).map((b) => [b.setup.toLowerCase(), b.planTags])),
        trades: recent,
        planned,
      });
    });
  /** `day`: log a new Moment on a past day (from the daily review). */
  const openMoment = (current: Moment | null, day?: string) => {
    loadSuggestions(day);
    setMoment((m) => ({ open: true, current, day, shown: (m.shown ?? 0) + 1 }));
  };
  const [forecastDay, setForecastDay] = useState<{ open: boolean; date: string; shown?: number }>({ open: false, date: '' });
  const [forecastVersion, setForecastVersion] = useState(0);
  const forecasts: ForecastAccess = useMemo(() => ({ store: forecastStore, version: forecastVersion, open: (date) => (loadSuggestions(date), setForecastDay((f) => ({ open: true, date, shown: (f.shown ?? 0) + 1 }))) }), [forecastStore, forecastVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  // A forecast popped out into its own window opens straight away, filling it.
  useEffect(() => {
    if (!POPPED_FORECAST) return;
    document.documentElement.classList.add('is-popout');
    forecasts.open(POPPED_FORECAST);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // M opens a new Moment and F today's forecast, unless you're typing or another window is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const key = e.key.toLowerCase();
      if ((key !== 'm' && key !== 'f') || e.metaKey || e.ctrlKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      if (key === 'm') openMoment(null);
      else forecasts.open(new Date().toLocaleDateString('en-CA'));
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const analyseSel = useAnalyseMode();
  const analyseMode = selectionKey(analyseSel);
  const analysed = useMemo(() => analysedView(trades, analyseSel, tests), [analyseMode, trades, tests]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void trades.list().then(dedupeTrades).then((l) => setAnalyseCounts({ taken: takenOnly(l).length, missed: missedOnly(l).length, backtest: backtestOnly(l).length })), [trades, route.view]);

  const { view, sub, period, psych, date, setup, project } = route;
  const crumb =
    (view === 'performance' || view === 'settings') && sub !== 'overview' ? SUB_LABEL[sub] : view === 'review' ? SUB_LABEL[period] : view === 'psychology' && psych === 'flow' ? SUB_LABEL.flow : undefined;
  return (
    <LessonsContext.Provider value={lessonServices}>
    <ClipsProvider store={clips} trades={listTrades}>
    <AppShell
      view={view}
      sub={crumb}
      // On a Lab project the phone's + logs a test there, not a live trade.
      onLog={canLog ? (view === 'lab' && project ? { label: 'Log test', run: () => void openLog({ lab_project: project.id }) } : { label: 'Log', run: () => void openLog() }) : { label: 'Moment', run: () => openMoment(null) }}
      action={
        <>
          <ClipButton />
          <button className="btn btn--sm btn--pill" onClick={() => openMoment(null)} title="New Moment (M)" aria-keyshortcuts="M">
            + Moment
          </button>
          {canLog && (
            <button className={`btn btn--sm btn--pill topbar__log ${logSave === 'saved' ? 'is-saved' : ''}`} onClick={() => void openLog()} disabled={logSave === 'saving'} aria-live="polite">
              {logSave === 'saving' ? (
                <>
                  <Spinner /> Saving trade…
                </>
              ) : logSave === 'saved' ? (
                <>
                  <Icon name="check" size={14} /> Logged
                </>
              ) : (
                'Log trade'
              )}
            </button>
          )}
        </>
      }
      connection={{
        live: !demo,
        title: member ? `Taurus · ${account?.email ?? 'Your account'}` : demo ? 'Notion · Demo workspace' : `Notion · ${status.workspace ?? 'Connected'}`,
        subtitle: member ? 'Your account' : demo ? 'Demo data' : 'Live',
        sync: onSync
          ? {
              ...sync,
              message: sync.state === 'idle' && unsent ? `${unsent} edit${unsent === 1 ? '' : 's'} waiting to reach Notion` : sync.message,
              onSync: () => void runSync(true),
            }
          : undefined,
      }}
    >
      <TestSiteBanner />
      <UndoToast />
      {forecastDay.date && (
        <ForecastDialog
          key={forecastDay.date}
          open={forecastDay.open}
          reveal={forecastDay.shown}
          date={forecastDay.date}
          store={forecastStore}
          pairs={suggest.pairs}
          setups={suggest.setups}
          mainRules={suggest.mainRules}
          setupRules={suggest.setupRules}
          onClose={() => (POPPED_FORECAST ? close() : setForecastDay((f) => ({ ...f, open: false })))}
          onSaved={() => setForecastVersion((v) => v + 1)}
          onPopOut={POPPED_FORECAST ? undefined : () => (popOutForecast(forecastDay.date), setForecastDay((f) => ({ ...f, open: false })))}
        />
      )}
      <MomentDialog
        key={moment.current?.id ?? `new-${newMoments}-${moment.day ?? ''}`}
        open={moment.open}
        reveal={moment.shown}
        moment={moment.current}
        day={moment.day}
        onClose={() => setMoment((m) => ({ ...m, open: false }))}
        onSaved={(m) => {
          if (!moment.current) setNewMoments((n) => n + 1);
          setMoment((s) => (s.current ? { ...s, current: m } : { open: false, current: null }));
          setDataVersion((v) => v + 1);
        }}
        onDeleted={() => {
          setMoment({ open: false, current: null });
          setDataVersion((v) => v + 1);
        }}
        onTookIt={(m) => {
          setMoment({ open: false, current: null });
          setLinkMoment(m);
          void openLog({ currency_pair: m.pair, setup: m.setup, trade_date: momentDay(m) });
        }}
        services={momentServices}
        trades={suggest.trades}
        pairs={suggest.pairs}
        setups={suggest.setups}
        planned={moment.current ? [] : suggest.planned}
      />
      {(!demo || member) && <QuickLogDialog local={localTrades} pairs={logPairs} history={logHistory.trades} planTags={logHistory.plan} prefill={logPrefill} open={!!journals?.length} onClose={() => {
            setJournals(null);
            setLinkMoment(null);
          }}
          onSaving={onLogSaving} sync={tradeSync} connector={services.connector} datasets={journals ?? []} />}
      {linkError && (
        <p className="mode-banner" role="alert">
          {linkError}{' '}
          <button className="btn btn--ghost btn--sm" onClick={() => setLinkError(null)}>
            OK
          </button>
        </p>
      )}
      {freshData && (
        <p className="mode-banner" role="status">
          New data from Notion.{' '}
          <button className="btn btn--ghost btn--sm" onClick={showFresh}>
            Show it
          </button>
        </p>
      )}
      {firstRun && <FirstRun state={firstRun} onClose={() => setFirstRun(null)} />}
      <Fragment key={dataVersion}>
        {(view === 'settings' || view === 'imports') && demo && !member && <ModeBanner status={status} />}
        {view === 'overview' && <OverviewPage trades={trades} tradesVersion={tradesVersion} plans={plans} accounts={accounts} daily={daily} moments={{ repo: moments, open: openMoment, create: () => openMoment(null) }} forecasts={forecasts} onLogTrade={canLog ? () => void openLog() : undefined} live={!demo} flow={{ repo: flow, sync: tradeSync }} />}
        {view === 'journal' && <JournalPage trades={trades} sync={tradeSync} connector={services.connector} live={!demo} moments={{ repo: moments, open: openMoment }} pages={pages} />}
        {view === 'performance' && sub === 'overview' && <PerformanceOverview key={analyseMode} trades={analysed} />}
        {view === 'performance' && sub === 'tags' && <TagsPerformance key={analyseMode} trades={analysed} />}
        {view === 'strategy' && <StrategyPage key={analyseMode} trades={analysed} setup={setup} />}
        {view === 'plan' && playbook && <TradingPlanPage trades={trades} playbook={playbook} sync={tradeSync} live={!demo} setup={setup} pages={pages} />}
        {view === 'review' && (
          <ReviewPage key={period} trades={trades} period={period} date={date} flow={flow} daily={daily} plans={plans} publishing={{ live: !demo, connector: services.connector, apiBase: '/api/notion', sync: tradeSync }} moments={{ services: momentServices, open: openMoment }} forecasts={forecasts} pages={pages} />
        )}
        {view === 'psychology' && psych === 'overview' && <PsychologyPage key={analyseMode} trades={analysed} flow={flow} moments={moments} />}
        {view === 'psychology' && psych === 'flow' && <FlowZonePage key={analyseMode} trades={analysed} flow={flow} />}
        {view === 'missed' && <MissedTradesPage trades={trades} sync={tradeSync} connector={services.connector} live={!demo} />}
        {view === 'lab' && !project && <LabPage trades={trades} services={lessonServices} />}
        {view === 'lab' && project && (
          <ProjectPage datasetId={project.id} tab={project.tab} trades={trades} sync={tradeSync} connector={services.connector} live={!demo} moments={{ repo: moments, open: openMoment }} onLog={canLog ? (p) => void openLog(p) : undefined} />
        )}
        {view === 'imports' && <ImportWizard services={services} />}
        {view === 'settings' && sub === 'tags' && <TagsSettings trades={trades} sync={tradeSync} connector={services.connector} live={!demo} />}
        {view === 'settings' && sub !== 'tags' && <SettingsPage services={services} trades={trades} live={!demo} account={account} />}
        {view === 'accounts' && <AccountsPage trades={trades} accounts={accounts} services={services} send={sendEdit ?? null} onSaved={() => void runSync(true)} />}
      </Fragment>
    </AppShell>
    </ClipsProvider>
    </LessonsContext.Provider>
  );
}

/** Top bar: start a watching session (C). Phones, which can't record the screen, add a video instead. */
function ClipButton() {
  const api = useClips();
  if (!api) return null;
  return (
    <button className="btn btn--sm btn--pill" onClick={() => api.start()} disabled={api.recording} title="Clip a video (C)" aria-keyshortcuts="C">
      <Icon name="video" size={14} /> Clip
    </button>
  );
}
