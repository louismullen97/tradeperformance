import { LOCAL_JOURNAL, TradeSync } from './domain/trades/writeback';
import { sendTradeEdit } from './sources/http/reviewPublisher';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, NOTION_SYNCED } from './app/App';
import { syncPrefs } from './sources/http/prefsSync';
import { installMotion } from './ui/motion';
import { LocalStorageFlowRepository } from './domain/flow/flow';
import { createDailyTarget, createFlowTarget, createPlanTarget, createPlaybookTarget, createTradeTarget, createAccountTarget, createMomentTarget, createLessonTarget, createTestTarget } from './domain/import/targets';
import type { Moment } from './domain/moments/moments';
import { PageStore } from './sources/http/pages';
import { ClipStore } from './sources/http/clips';
import { LessonRows } from './features/lab/saveLesson';
import { PagePopout } from './features/lab/PagesView';
import { ClipsProvider } from './features/clips/ClipsProvider';
import { SharedForecast } from './features/forecast/SharedForecast';
import { SharedDayPage } from './features/review/SharedDayPage';
import { SharedPage } from './features/lab/SharedPage';
import type { StrategyTest } from './domain/tests/tests';
import { LocalStoragePlaybookRepository, LocalStorageRows, withPlaybook } from './domain/centre/playbook';
import type { AccountProfile } from './domain/accounts/accounts';
import { removeForeignData } from './domain/centre/cleanup';
import { autoSync } from './domain/centre/sync';
import { loadCentre } from './domain/centre/settings';
import { LocalStorageDailyRepository, LocalStoragePlanRepository } from './domain/review/daily';
import { LocalStorageTradeRepository, type TradeRepository } from './domain/trades/repository';
import { DB_TRADES_KEY, LOGGED_SEQ, pullTrades, pushTrades, readsFromDb } from './sources/http/db';
import { LocalStorageMappingRepository } from './domain/mapping/repository';
import type { DataSourceConnector } from './domain/source/types';
import type { ImportServices } from './features/import-wizard/useImportWizard';
import { HttpConnector, type ConnectionStatus } from './sources/http/httpConnector';
import { MockNotionConnector } from './sources/notion/mockConnector';
import { CsvConnector } from './sources/csv/csvConnector';
import { switchUser } from './domain/account/viewer';
import { pushEmbedConfig, withEmbedSync } from './sources/http/embeds';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/features.css';

const NOTION_API = '/api/notion';

/**
 * Composition root. Uses the live Notion backend when the server has a token,
 * otherwise demo data. `?demo` forces demo data.
 */
async function resolveConnector(me: Me | null): Promise<{ connector: DataSourceConnector; status: ConnectionStatus; demo: boolean }> {
  if (new URLSearchParams(location.search).has('demo')) {
    return { connector: new MockNotionConnector(), status: { mode: 'unconfigured' }, demo: true };
  }
  // A tester's account: no Notion (the site's Notion is the owner's); journals come in as CSV files.
  if (me && !me.owner) return { connector: new CsvConnector(), status: { mode: 'unconfigured' }, demo: true };
  let status: ConnectionStatus;
  try {
    status = await HttpConnector.status(NOTION_API);
  } catch {
    status = { mode: 'error', error: { code: 'unreachable', message: 'The Taurus backend is not reachable.' } };
  }
  return status.mode === 'live'
    ? { connector: new HttpConnector('notion', 'Notion', NOTION_API), status, demo: false }
    : { connector: new MockNotionConnector(), status, demo: true };
}

interface Me {
  id: string;
  owner: boolean;
  email: string | null;
}

/** Who is signed in. Null offline or on an older server: then the browser's data is used as it is. */
async function whoAmI(): Promise<Me | null> {
  if (new URLSearchParams(location.search).has('demo')) return null;
  try {
    const res = await fetch('/api/me');
    return res.ok ? ((await res.json()) as Me) : null;
  } catch {
    return null;
  }
}

/** A tester's trades live in their account: pulled down on a new device, sent up after every import. */
async function accountTrades(): Promise<TradeRepository> {
  const local = new LocalStorageTradeRepository();
  if ((await local.count()) === 0) await pullTrades(local).catch(() => undefined);
  const backUp = () => void local.list().then(pushTrades).catch(() => undefined);
  return {
    upsertMany: async (t) => {
      const r = await local.upsertMany(t);
      backUp();
      return r;
    },
    list: () => local.list(),
    count: () => local.count(),
    removeDataset: async (id) => {
      const n = await local.removeDataset(id);
      backUp();
      return n;
    },
    remove: async (id) => {
      await local.remove(id);
      backUp();
    },
  };
}

/** When the session expires on the hosted app, any API call returns 401 — reload to show the sign-in page. */
function watchSession() {
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const res = await original(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    if (res.status === 401 && url.includes('/api/') && !url.includes('/api/login')) location.reload();
    return res;
  };
}

async function main() {
  // A published forecast: public, so no sign-in, sync or app around it.
  const shared = /^\/f\/([0-9a-f]{32}\.[\w-]+)$/.exec(location.pathname);
  if (shared) return createRoot(document.getElementById('root')!).render(<SharedForecast token={shared[1]} />);
  const sharedDay = /^\/d\/([0-9a-f]{32})$/.exec(location.pathname);
  if (sharedDay) return createRoot(document.getElementById('root')!).render(<SharedDayPage token={sharedDay[1]} />);
  const sharedPage = /^\/p\/([0-9a-f]{32})$/.exec(location.pathname);
  if (sharedPage) return createRoot(document.getElementById('root')!).render(<SharedPage token={sharedPage[1]} />);
  watchSession();
  const me = await whoAmI();
  // Before anything reads localStorage: this browser's data must be the signed-in account's.
  if (me) switchUser(me.id);
  // A Lab page popped out into its own window: just the page, no Notion sync.
  const popout = /^#\/popout\/page\/([^?]+)/.exec(location.hash);
  if (popout) {
    installMotion();
    const remote = !location.hash.includes('local=1');
    // Clips recorded here belong to this page and show in Knowledge › Clips too; tag suggestions come from this browser's trades.
    const listTrades = () => new LocalStorageTradeRepository().list();
    return createRoot(document.getElementById('root')!).render(
      <ClipsProvider store={new ClipStore(remote)} trades={listTrades}>
        <PagePopout store={new PageStore(remote)} id={decodeURIComponent(popout[1])} remote={remote} />
      </ClipsProvider>,
    );
  }
  const member = !!me && !me.owner;
  const { connector, status, demo } = await resolveConnector(me);
  const trades = member ? await accountTrades() : new LocalStorageTradeRepository();
  const flow = new LocalStorageFlowRepository();
  const daily = new LocalStorageDailyRepository();
  const plans = new LocalStoragePlanRepository();
  const playbook = new LocalStoragePlaybookRepository();
  const accounts = new LocalStorageRows<AccountProfile>('tradelens.accounts.v1');
  const moments = new LocalStorageRows<Moment>('tradelens.moments.v1');
  const pages = new PageStore(!demo);
  const clips = new ClipStore(!demo);
  const lessons = new LessonRows('tradelens.lessons.v1', pages);
  // Notion sync waits for the first settings pull: it needs your Lab projects to keep their tests out of live stats.
  let prefsReady: Promise<unknown> = Promise.resolve();
  if (!demo) {
    // Habits, reflections and mistakes from your other devices; the page re-reads them when they change.
    const refreshPrefs = syncPrefs(pages, () => window.dispatchEvent(new Event(NOTION_SYNCED)));
    prefsReady = refreshPrefs().catch(() => undefined);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void refreshPrefs());
  }
  const tests = new LocalStorageRows<StrategyTest>('tradelens.tests.v1');
  const mappings = demo ? new LocalStorageMappingRepository() : withEmbedSync(new LocalStorageMappingRepository());
  if (!demo) void pushEmbedConfig(mappings);
  const services: ImportServices = {
    connector,
    mappings,
    targets: [createTradeTarget(trades), createDailyTarget(daily), createFlowTarget(flow), createPlanTarget(plans), createPlaybookTarget(playbook), createAccountTarget(accounts), createMomentTarget(moments), createLessonTarget(lessons), createTestTarget(tests)],
    removeTrades: (id) => trades.removeDataset(id),
  };

  // Live workspace: drop demo journals and switched-off databases so only real data shows.
  if (!demo) {
    try {
      const live = await connector.listDatasets();
      await removeForeignData({ trades, flow, daily, playbook, accounts, moments, lessons, tests }, live.map((d) => d.id), loadCentre().excluded ?? []);
    } catch {
      /* Notion unreachable — keep everything rather than guess */
    }
  }

  // Tradelens' own database (Phase 1): optionally read trades from it; Notion still feeds it after every sync.
  let shown: TradeRepository = trades;
  if (!demo && readsFromDb()) {
    const copy = new LocalStorageTradeRepository(undefined, DB_TRADES_KEY);
    await pullTrades(copy).catch(() => undefined); // offline: the local copy still works
    if ((await copy.count()) > 0) shown = copy;
  }
  const copyToDb = async () => {
    try {
      // Trades logged in Tradelens live only in the shown copy when reading from the database: send those too.
      const logged = shown !== trades ? (await shown.list()).filter((t) => t.source.datasetId === LOCAL_JOURNAL) : [];
      if ((await pushTrades([...(await trades.list()), ...logged])) !== null && shown !== trades) await pullTrades(shown);
    } catch {
      /* the database is a copy for now; Notion keeps working without it */
    }
  };

  // A trade logged in Tradelens has no Notion copy: back it up to the database as soon as it changes.
  const isLogged = (id: string) => id.includes(`:${LOCAL_JOURNAL}:`);
  // Trades logged in another browser (or the dock app, which keeps its own storage) live only in the database: bring them here.
  if (!demo && shown === trades) await pullTrades(trades, { seqKey: LOGGED_SEQ, only: isLogged }).catch(() => undefined);
  const hasTrades = (await shown.count()) > 0;
  const backedUp: TradeRepository = demo
    ? shown
    : {
        list: () => shown.list(),
        count: () => shown.count(),
        removeDataset: (id) => shown.removeDataset(id),
        upsertMany: async (t) => {
          const r = await shown.upsertMany(t);
          if (t.some((x) => isLogged(x.id))) void copyToDb();
          return r;
        },
        remove: async (id) => {
          await shown.remove(id);
          // Reading from the database: drop the Notion copy too, or the next copy to the database brings the trade back.
          if (shown !== trades) await trades.remove(id);
          if (isLogged(id) || shown !== trades) void copyToDb();
        },
      };
  const tradeRepo = withPlaybook(backedUp, playbook);
  const tradeSync = new TradeSync(tradeRepo, mappings, demo ? null : (req) => sendTradeEdit(NOTION_API, req));
  if (!demo) window.addEventListener('online', () => void tradeSync.flush());

  installMotion();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App
        accounts={accounts}
        services={services}
        trades={tradeRepo}
        tradeSync={tradeSync}
        flow={flow}
        daily={daily}
        plans={plans}
        moments={moments}
        lessons={lessons}
        pages={pages}
        clips={clips}
        tests={tests}
        playbook={playbook}
        status={status}
        demo={demo}
        account={me ?? undefined}
        hasTrades={hasTrades}
        onSync={
          demo
            ? undefined
            : async (force, onProgress) => {
                await prefsReady;
                const result = await autoSync(services, tradeSync, { ...(force ? { minGapMs: 0 } : {}), onProgress });
                if (shown !== trades) await copyToDb();
                else void copyToDb();
                return result;
              }
        }
        sendEdit={demo ? undefined : (req) => sendTradeEdit(NOTION_API, req)}
      />
    </StrictMode>,
  );
}

void main();
