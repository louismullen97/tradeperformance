import { planKey, type DailyRepository, type PlanRepository } from '../../domain/review/daily';
import { periodRange } from '../../domain/analytics/review';
import { journalLink } from '../../domain/journal/journalQuery';
import { activeFocusAreas } from '../../domain/review/focus';
import { FocusAreas } from '../review/FocusAreas';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useFlip } from '../../ui/motion';
import { getDimension } from '../../domain/analytics/dimensions';
import { dailyStats, performance } from '../../domain/analytics/analytics';
import type { TradeRepository } from '../../domain/trades/repository';
import { missedOnly, openOnly, takenOnly } from '../../domain/trades/status';
import { liveOpen } from '../../domain/lab/projects';
import { AccountsPanel } from '../accounts/AccountsPanel';
import { hiddenAccounts, isHidden } from '../../domain/accounts/hidden';
import { TodayPanel } from './TodayPanel';
import type { LocalStorageRows } from '../../domain/centre/playbook';
import type { Moment } from '../../domain/moments/moments';
import type { AccountRepository } from '../../domain/accounts/accounts';
import { amountOf, cumulativeR } from '../../domain/trades/summary';
import { EquityCurve } from '../../ui/charts/EquityCurve';
import { DEFAULT_BOXES, loadBoxes, saveBoxes, STAT_BOXES } from '../../domain/dashboard/statBoxes';
import type { StandardTrade } from '../../domain/trades/types';
import { expectedNews, groupByLocalDate, type NewsEvent } from '../../domain/news/types';
import { fetchNews } from '../../sources/news/newsClient';
import type { ForecastAccess } from '../forecast/ForecastDialog';
import { PageHeader } from '../../ui/PageHeader';
import { Badge, fmtDate, fmtPct, fmtR, Icon, signTone, Stat } from '../../ui/primitives';
import { fmtMetric, metricValue, TradeCalendar, type CalendarMetric } from './TradeCalendar';
import type { FlowRepository } from '../../domain/flow/flow';
import type { TradeSync } from '../../domain/trades/writeback';

/** Up to 6 per row, balanced across rows (8 boxes → 4 + 4, not 6 + 2). */
const fitColumns = (n: number) => Math.ceil(n / Math.ceil(n / 6));

const accountsOf = getDimension('account').values;
// Local date: the trading day (and daily loss limit) turns over at the trader's midnight, not UTC's.
const todayIso = () => new Date().toLocaleDateString('en-CA');
const longDate = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function initialMonth(trades: StandardTrade[]): { year: number; month: number } {
  const now = new Date();
  const thisMonth = now.toLocaleDateString('en-CA').slice(0, 7);
  const latest = trades.reduce((a, t) => (t.trade_date > a ? t.trade_date : a), '');
  const target = trades.some((t) => t.trade_date.startsWith(thisMonth)) || !latest ? thisMonth : latest.slice(0, 7);
  return { year: Number(target.slice(0, 4)), month: Number(target.slice(5, 7)) - 1 };
}

export function OverviewPage({
  trades: repo,
  tradesVersion,
  plans,
  accounts,
  daily,
  moments,
  forecasts,
  onLogTrade,
  live = false,
  flow,
}: {
  trades: TradeRepository;
  /** Bumps when a trade is logged, edited or deleted, so Today and the calendar re-read. */
  tradesVersion?: number;
  plans?: PlanRepository;
  accounts?: AccountRepository;
  daily?: DailyRepository;
  moments?: { repo: LocalStorageRows<Moment>; open: (m: Moment) => void; create: () => void };
  forecasts?: ForecastAccess;
  /** Opens Log trade; absent in demo mode or before a journal is connected. */
  onLogTrade?: () => void;
  /** Saves day tags to Notion too; false in demo mode. */
  live?: boolean;
  flow?: { repo: FlowRepository; sync: TradeSync };
}) {
  const [allTrades, setTrades] = useState<StandardTrade[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [year, setYear] = useState('');
  const [openTrades, setOpenTrades] = useState<StandardTrade[]>([]);
  // A tab left open overnight: redraw when you come back and at midnight, so Today (habits, check-ins) is the new day.
  const [, setDay] = useState(todayIso);
  useEffect(() => {
    const check = () => setDay(todayIso());
    // Every minute, not one timer to midnight: that timer stalls while a laptop sleeps, and a dock app may never be hidden.
    const t = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    addEventListener('focus', check);
    return () => (clearInterval(t), document.removeEventListener('visibilitychange', check), removeEventListener('focus', check));
  }, []);
  const accountNames = useMemo(() => {
    const hidden = hiddenAccounts();
    return [...new Set((allTrades ?? []).flatMap(accountsOf))].filter((a) => !isHidden(a, hidden)).sort((a, b) => a.localeCompare(b));
  }, [allTrades]);
  const years = useMemo(() => [...new Set((allTrades ?? []).map((t) => t.trade_date.slice(0, 4)))].sort().reverse(), [allTrades]);
  // The switchers drive the boxes, calendar and day panel; Today and accounts stay across all accounts.
  const trades = useMemo(
    () => allTrades && allTrades.filter((t) => (!picked.length || accountsOf(t).some((a) => picked.includes(a))) && (!year || t.trade_date.startsWith(year))),
    [allTrades, picked, year],
  );
  const [boxes, setBoxesState] = useState(loadBoxes);
  const [editing, setEditing] = useState(false);
  const metricsRef = useRef<HTMLDivElement>(null);
  useFlip(metricsRef, boxes.join());
  const setBoxes = (b: string[]) => {
    setBoxesState(b);
    saveBoxes(b);
  };
  const [ym, setYm] = useState<{ year: number; month: number } | null>(null);
  const [metric, setMetric] = useState<CalendarMetric>('r');
  const [selected, setSelected] = useState<string | null>(null);
  const [missed, setMissed] = useState<StandardTrade[]>([]);
  const [news, setNews] = useState<Map<string, NewsEvent[]>>(new Map());
  const [newsError, setNewsError] = useState<string | undefined>();
  const [forecastDays, setForecastDays] = useState<Set<string>>(new Set());

  // High-impact economic news for the visible month (optional — empty on failure).
  useEffect(() => {
    if (!ym) return;
    const from = new Date(Date.UTC(ym.year, ym.month, 1)).toISOString().slice(0, 10);
    const to = new Date(Date.UTC(ym.year, ym.month + 1, 0)).toISOString().slice(0, 10);
    let live = true;
    void fetchNews(from, to).then(({ events, error }) => {
      if (!live) return;
      // Beyond the week the feed covers, show the jobs report on its expected date.
      const covered = events.reduce((m, e) => (e.datetime.slice(0, 10) > m ? e.datetime.slice(0, 10) : m), new Date().toLocaleDateString('en-CA'));
      setNews(groupByLocalDate([...events, ...expectedNews(from, to, covered)]));
      setNewsError(error);
    });
    forecasts?.store.list(from, to).then((l) => live && setForecastDays(new Set(l.map((f) => f.date))), () => {});
    return () => {
      live = false;
    };
  }, [ym, forecasts?.store, forecasts?.version]);

  const firstRead = useRef(true);
  useEffect(() => {
    void repo.list().then((all) => {
      setOpenTrades(liveOpen(openOnly(all)));
      setMissed(missedOnly(all));
      const list = takenOnly(all);
      setTrades(list);
      if (!firstRead.current) return; // a later re-read keeps the month and day you're looking at
      firstRead.current = false;
      setYm(initialMonth(list));
      const latest = list.reduce((a, t) => (t.trade_date > a ? t.trade_date : a), '');
      setSelected(latest || null);
    });
  }, [repo, tradesVersion]);

  const days = useMemo(() => dailyStats(trades ?? []), [trades]);
  const perf = useMemo(() => performance(trades ?? []), [trades]);
  const equity = useMemo(() => {
    const sorted = [...(trades ?? [])].sort((a, b) => a.trade_date.localeCompare(b.trade_date));
    return cumulativeR(sorted).map((p, i) => ({ ...p, tradeR: sorted[i].result_r, label: `${sorted[i].currency_pair} ${sorted[i].setup}` }));
  }, [trades]);
  const hasAmount = (trades ?? []).some((t) => amountOf(t) !== null);

  if (!trades || !ym) return null;

  if (allTrades!.length === 0) {
    return (
      <div className="page">
        <PageHead />
        <div className="panel empty-state">
          <span className="empty-state__icon">
            <Icon name="grid" size={20} />
          </span>
          <h2 className="step-title">Your trading calendar lives here</h2>
          <p className="step-sub">Import your journal from Notion to see your daily results and streaks.</p>
          <a className="btn btn--primary" href="#/settings">
            Import trades <Icon name="arrowRight" />
          </a>
        </div>
      </div>
    );
  }

  const day = selected ? days.get(selected) : undefined;
  const week = periodRange('week', todayIso());
  const openObjectives = plans ? plans.get(planKey('week', week.start)).filter((i) => i.text.trim() && i.status === 'open').length : 0;
  const moveMonth = (delta: number) => {
    const d = new Date(Date.UTC(ym.year, ym.month + delta, 1));
    setYm({ year: d.getUTCFullYear(), month: d.getUTCMonth() });
  };

  return (
    <div className="page">
      <PageHead onCustomise={() => setEditing((e) => !e)} />

      <div className="overview-filters">
        {years.length > 1 && (
          <div className="segmented segmented--pills" role="radiogroup" aria-label="Year">
            {['', ...years].map((y) => (
              <button key={y || 'all'} type="button" role="radio" aria-checked={year === y} className={year === y ? 'is-active' : ''} onClick={() => {
                  setYear(y);
                  // The calendar opens on that year's latest trade.
                  const last = (allTrades ?? []).filter((t) => t.trade_date.startsWith(y)).map((t) => t.trade_date).sort().at(-1);
                  if (y && last) setYm({ year: Number(last.slice(0, 4)), month: Number(last.slice(5, 7)) - 1 });
                }}>
                {y || 'All years'}
              </button>
            ))}
          </div>
        )}
        {accountNames.length > 1 && (
          // One account, or several together: each tap adds or removes it; All clears.
          <div className="segmented segmented--pills" role="group" aria-label="Accounts">
            <button type="button" aria-pressed={!picked.length} className={!picked.length ? 'is-active' : ''} onClick={() => setPicked([])}>
              All accounts
            </button>
            {accountNames.map((a) => (
              <button key={a} type="button" aria-pressed={picked.includes(a)} className={picked.includes(a) ? 'is-active' : ''} onClick={() => setPicked((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]))}>
                {a}
              </button>
            ))}
          </div>
        )}
      </div>


      {boxes.length > 0 && (
        <div ref={metricsRef} className="metrics metrics--fit" style={{ '--n': fitColumns(boxes.length) } as CSSProperties}>
          {boxes.map((k) => {
            const b = STAT_BOXES.find((x) => x.key === k)!;
            const v = b.show(perf);
            return (
              <Stat
                key={k}
                flip={k}
                label={b.label}
                value={v.value}
                tone={v.tone}
                foot={
                  <>
                    {v.foot}
                    {k === 'win_rate' && perf.winRate !== null && (
                      <div className="meter meter--split" aria-hidden="true">
                        <span style={{ width: `${perf.winRate * 100}%` }} />
                      </div>
                    )}
                  </>
                }
              />
            );
          })}
        </div>
      )}
      {editing && <BoxPicker boxes={boxes} onChange={setBoxes} onDone={() => setEditing(false)} />}

      <div className="dash-top">
      <TradeCalendar
        year={ym.year}
        month={ym.month}
        days={days}
        metric={metric}
        metrics={hasAmount ? ['r', 'pct', 'amount'] : ['r', 'pct']}
        selected={selected}
        today={todayIso()}
        onSelect={setSelected}
        forecasts={forecastDays}
        onForecast={forecasts?.open}
        onMonthChange={moveMonth}
        onToday={() => {
          const now = new Date();
          setYm({ year: now.getFullYear(), month: now.getMonth() });
        }}
        news={news}
        newsError={newsError}
        onMetricChange={setMetric}
      />
        <TodayPanel
          today={todayIso()}
          taken={allTrades!}
          open={openTrades}
          missed={missed}
          daily={daily}
          moments={moments}
          forecasts={forecasts}
          onLogTrade={onLogTrade}
          openObjectives={openObjectives}
          publishing={{ live, apiBase: '/api/notion' }}
          flow={flow}
        />
      </div>


      <div className="dash-row">
        <section className="panel">
          <header className="panel__head">
            <h3 className="section-title">Equity</h3>
            <span className="panel__aside muted num">
              {trades.length} trades · {fmtR(perf.netR)}
            </span>
          </header>
          <div className="panel__body">
            <EquityCurve points={equity} height={260} ariaLabel={`Cumulative R for all trades, ending at ${fmtR(perf.netR)}`} />
          </div>
        </section>
        {accounts && <AccountsPanel trades={allTrades!} repo={accounts} today={todayIso()} />}
      </div>

        <section className="panel">
          <header className="panel__head">
            <h3 className="section-title">{selected ? longDate.format(new Date(`${selected}T00:00:00Z`)) : 'Select a day'}</h3>
            {day && (
              <span className={`panel__aside num ${signTone(metricValue(day, metric))}`}>{fmtMetric(metricValue(day, metric), metric)}</span>
            )}
            {selected && (
              <a className="btn btn--sm btn--ghost" href={`#/review/day/${selected}`}>
                Review and assess this day
              </a>
            )}
          </header>
          {day ? (
            <ul className="day-list">
              {day.trades.map((t) => (
                <li key={t.id}>
                  <div className="day-list__main">
                    <strong>{t.currency_pair}</strong>
                    <span className="muted">
                      {t.setup}
                      {typeof t.optional.management_style === 'string' ? ` · ${t.optional.management_style}` : ''}
                      {typeof t.optional.trading_session === 'string' ? ` · ${t.optional.trading_session}` : ''}
                    </span>
                  </div>
                  <span className={`num ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</span>
                  <span className={`num muted`}>{fmtPct(t.profit_loss_percentage)}</span>
                  {t.source.recordUrl && (
                    <a className="icon-btn" href={t.source.recordUrl} target="_blank" rel="noreferrer" aria-label="Open in Notion">
                      <Icon name="external" size={14} />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="panel__body muted">No trades on this day. Click a day with trades to see them here.</p>
          )}
          <footer className="panel__foot">
            <Badge tone="neutral">{fmtDate(trades.reduce((a, t) => (t.trade_date < a ? t.trade_date : a), trades[0].trade_date))}</Badge>
            <span className="muted">to</span>
            <Badge tone="neutral">{fmtDate(trades.reduce((a, t) => (t.trade_date > a ? t.trade_date : a), ''))}</Badge>
            {selected && (
              <a className="link" href={journalLink({ from: selected, to: selected })}>
                This day in the Journal
              </a>
            )}
            <a className="link" href="#/journal">
              All trades <Icon name="arrowRight" size={12} />
            </a>
          </footer>
        </section>

      {plans && activeFocusAreas(plans.entries()).length > 0 && <FocusAreas entries={activeFocusAreas(plans.entries())} trades={trades} today={todayIso()} compact />}
    </div>
  );
}

function PageHead({ onCustomise }: { onCustomise?: () => void }) {
  return (
    <PageHeader
      title="Dashboard"
      actions={
        onCustomise && (
          <button className="btn btn--ghost btn--sm" onClick={onCustomise}>
            <Icon name="settings" size={14} /> Customise
          </button>
        )
      }
    />
  );
}

/** Pick which data boxes show in the top row, and their order. */
function BoxPicker({ boxes, onChange, onDone }: { boxes: string[]; onChange: (b: string[]) => void; onDone: () => void }) {
  const listRef = useRef<HTMLUListElement>(null);
  useFlip(listRef, boxes.join());
  const [dragging, setDragging] = useState<string | null>(null);
  // Dragging over another box moves the dragged one into its place now; the rest glide aside.
  const dragOver = (e: React.DragEvent<HTMLLIElement>, k: string) => {
    if (!dragging) return;
    e.preventDefault();
    // A box still gliding out of the way doesn't count, or the two would swap back and forth.
    if (k === dragging || e.currentTarget.getAnimations().length) return;
    const next = boxes.filter((x) => x !== dragging);
    next.splice(boxes.indexOf(k), 0, dragging);
    onChange(next);
  };
  const move = (i: number, d: number) => {
    const next = [...boxes];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  const rest = STAT_BOXES.filter((b) => !boxes.includes(b.key));
  const label = (k: string) => STAT_BOXES.find((b) => b.key === k)!.label;
  return (
    <section className="panel box-picker" aria-label="Customise data boxes">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Data boxes</h2>
          <p className="section-sub">Choose what shows across the top of the Dashboard, and in what order.</p>
        </div>
        <button className="btn btn--ghost btn--sm" onClick={() => onChange(DEFAULT_BOXES)}>
          Reset
        </button>
        <button className="btn btn--primary btn--sm" onClick={onDone}>
          Done
        </button>
      </header>
      <div className="panel__body box-picker__cols">
        <div>
          <h3 className="label">Showing ({boxes.length})</h3>
          {boxes.length === 0 && <p className="muted small">None — the row is hidden.</p>}
          <ul className="box-picker__list" ref={listRef}>
            {boxes.map((k, i) => (
              <li
                key={k}
                data-flip={k}
                draggable
                className={dragging === k ? 'is-dragging' : ''}
                onDragStart={(e) => (e.dataTransfer.setData('text/plain', k), (e.dataTransfer.effectAllowed = 'move'), setDragging(k))}
                onDragOver={(e) => dragOver(e, k)}
                onDrop={(e) => e.preventDefault()}
                onDragEnd={() => setDragging(null)}
              >
                <span>{label(k)}</span>
                <button className="icon-btn" aria-label={`Move ${label(k)} left`} disabled={i === 0} onClick={() => move(i, -1)}>
                  <Icon name="chevronRight" size={14} className="box-picker__left" />
                </button>
                <button className="icon-btn" aria-label={`Move ${label(k)} right`} disabled={i === boxes.length - 1} onClick={() => move(i, 1)}>
                  <Icon name="chevronRight" size={14} />
                </button>
                <button className="icon-btn" aria-label={`Remove ${label(k)}`} onClick={() => onChange(boxes.filter((x) => x !== k))}>
                  <Icon name="x" size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="label">Add</h3>
          <div className="box-picker__add">
            {rest.map((b) => (
              <button key={b.key} className="btn btn--ghost btn--sm" onClick={() => onChange([...boxes, b.key])}>
                + {b.label}
              </button>
            ))}
            {rest.length === 0 && <p className="muted small">Every box is showing.</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
