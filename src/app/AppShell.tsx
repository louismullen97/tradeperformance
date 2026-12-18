import { useState, type ReactNode } from 'react';
import { Icon, relativeTime, Spinner, type IconName } from '../ui/primitives';

export type View = 'overview' | 'journal' | 'performance' | 'strategy' | 'plan' | 'review' | 'psychology' | 'missed' | 'lab' | 'imports' | 'accounts' | 'settings';

/** Six destinations; the views folded into one (e.g. Missed under Journal) light up their parent. */
const NAV: { label: string; icon: IconName; view: View; also?: View[] }[] = [
  { label: 'Dashboard', icon: 'grid', view: 'overview' },
  { label: 'Journal', icon: 'book', view: 'journal', also: ['missed'] },
  { label: 'Review', icon: 'refresh', view: 'review' },
  { label: 'Analyse', icon: 'chart', view: 'performance', also: ['strategy', 'psychology'] },
  { label: 'Trading plan', icon: 'target', view: 'plan' },
  { label: 'Lab', icon: 'sparkle', view: 'lab' },
  { label: 'Settings', icon: 'settings', view: 'settings', also: ['imports', 'accounts'] },
];

const CRUMBS: Record<View, string[]> = {
  overview: ['Dashboard'],
  journal: ['Journal'],
  missed: ['Journal', 'Missed'],
  review: ['Review'],
  performance: ['Analyse'],
  strategy: ['Analyse', 'Setups'],
  plan: ['Trading plan'],
  lab: ['Lab'],
  psychology: ['Analyse', 'Psychology'],
  accounts: ['Settings', 'Accounts'],
  settings: ['Settings'],
  imports: ['Settings', 'Import a database'],
};

function syncLine(s: SyncStatus): string {
  if (s.state === 'syncing') return 'Syncing…';
  if (s.state === 'error') return s.message ?? "Couldn't sync";
  const mins = s.lastSync ? Math.round((Date.now() - Date.parse(s.lastSync)) / 60_000) : null;
  const ago = mins === null ? '' : mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 24 * 60 ? `${Math.round(mins / 60)} h ago` : relativeTime(s.lastSync);
  const when = s.lastSync ? `Synced ${ago}` : 'Not synced yet';
  return s.message ? `${when} · ${s.message}` : when;
}

function Logo() {
  // Taurus "pause" mark: horns and head never touch.
  return (
    <svg width="30" height="30" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
      <path d="M2 2C4 34 24 46 50 46C76 46 96 34 98 2C88 24 70 32 50 32C30 32 12 24 2 2Z" />
      <path d="M20 52Q50 64 80 52C78 70 70 83 62 92Q50 100 38 92C30 83 22 70 20 52Z" />
    </svg>
  );
}

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'error';
  lastSync?: string;
  /** Plain-language reason when state is 'error', or a note (e.g. edits still waiting). */
  message?: string;
  onSync: () => void;
}

export interface ConnectionInfo {
  live: boolean;
  title: string;
  subtitle: string;
  sync?: SyncStatus;
}

/** Phones: the four everyday places plus Log in the middle; the rest stays in the menu. */
const TABS = [NAV[0], NAV[1], NAV[2], NAV[3]];

export function AppShell({
  children,
  connection,
  view,
  sub,
  action,
  onLog,
}: {
  children: ReactNode;
  connection: ConnectionInfo;
  view: View;
  sub?: string;
  action?: ReactNode;
  /** The big middle button of the phone tab bar: log a trade, or a Moment before any trades exist. */
  onLog?: { label: string; run: () => void };
}) {
  const [open, setOpen] = useState(false);
  const crumbs = sub ? [...CRUMBS[view], sub] : CRUMBS[view];

  return (
    <div className={`shell ${open ? 'is-nav-open' : ''}`}>
      <aside className="sidebar" aria-label="Main navigation">
        <a className="sidebar__brand" href="#/overview">
          <Logo />
          <span className="sidebar__word">TAURUS</span>
        </a>
        <nav className="sidebar__nav">
          <div className="sidebar__group">
            {NAV.map((item) => {
              const active = item.view === view || !!item.also?.includes(view);
              return (
                <a key={item.label} href={`#/${item.view}`} onClick={() => setOpen(false)} className={`sidebar__link ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined}>
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </a>
              );
            })}
          </div>
        </nav>
        <div className="sidebar__foot">
          <div className="sidebar__conn">
            <span className={`status-dot ${connection.live ? 'status-dot--live' : 'status-dot--idle'}`} />
            <div className="sidebar__conn-text">
              <div className="sidebar__conn-title">{connection.title}</div>
              <div className={`sidebar__conn-sub ${connection.sync?.state === 'error' ? 'is-error' : ''}`} role="status">
                {connection.sync ? syncLine(connection.sync) : connection.subtitle}
              </div>
            </div>
            {connection.sync && (
              <button className="icon-btn sidebar__sync" onClick={connection.sync.onSync} disabled={connection.sync.state === 'syncing'} aria-label="Sync with Notion now" title="Sync now">
                {connection.sync.state === 'syncing' ? <Spinner /> : <Icon name="refresh" size={14} />}
              </button>
            )}
          </div>
        </div>
      </aside>
      <div className="scrim" onClick={() => setOpen(false)} />

      <div className="main">
        <header className="topbar">
          <button className="icon-btn topbar__menu" aria-label="Open navigation" onClick={() => setOpen(true)}>
            <Icon name="menu" />
          </button>
          <nav className="crumbs" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <span key={`${c}-${i}`} className={`crumbs__item ${i === crumbs.length - 1 ? 'is-current' : ''}`} aria-current={i === crumbs.length - 1 ? 'page' : undefined}>
                {c}
              </span>
            ))}
          </nav>
          <div className="topbar__right">
            {action}
            <span className={`env-pill ${connection.live ? 'env-pill--live' : ''}`}>
              <span className={`status-dot ${connection.live ? 'status-dot--live' : 'status-dot--idle'}`} /> {connection.live ? 'Live' : 'Demo data'}
            </span>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
      <nav className="tabbar" aria-label="Main">
        {TABS.slice(0, 2).map((t) => tab(t, view))}
        {onLog && (
          <button type="button" className="tabbar__log" onClick={onLog.run}>
            <Icon name="plus" size={20} />
            <span>{onLog.label}</span>
          </button>
        )}
        {TABS.slice(2).map((t) => tab(t, view))}
      </nav>
    </div>
  );
}

function tab(item: (typeof NAV)[number], view: View) {
  const active = item.view === view || !!item.also?.includes(view);
  return (
    <a key={item.label} href={`#/${item.view}`} className={`tabbar__item ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined}>
      <Icon name={item.icon} size={20} />
      <span>{item.label === 'Dashboard' ? 'Today' : item.label}</span>
    </a>
  );
}
