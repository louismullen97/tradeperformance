import { useSlide } from '../../ui/motion';
import { Fragment, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { LessonsContext } from '../lab/saveLesson';
import { breakdown, dailyEquity, dailyStats, performance } from '../../domain/analytics/analytics';
import { getDimension } from '../../domain/analytics/dimensions';
import { tagSummary, type TagTone } from '../../domain/tags/tags';
import { likeForLike, pastPeriods, periodRange, shiftPeriod, PERIOD_NOUN, type ReviewPeriod } from '../../domain/analytics/review';
import type { FlowEntry, FlowRepository } from '../../domain/flow/flow';
import { buildAsr, PLAN_LABEL, REFLECTION } from '../../domain/review/asr';
import { loadReflection, reflected } from '../../domain/review/reflection';
import { dayRows, discipline, opportunityGaps, patterns, repeatableTags, monthByMonth, subPanels, tradeQuality } from '../../domain/review/centre';
import { centreTarget } from '../../domain/centre/settings';
import { syncPlanItem } from '../../sources/http/reviewPublisher';
import { markPublished, publishedReviews, reviewedWeeks, reviewState } from '../../domain/review/tradeReview';
import type { TradeSync } from '../../domain/trades/writeback';
import { carryForward, planKey, type DailyRepository, type DailyReview, type PlanItem, type PlanRepository } from '../../domain/review/daily';
import type { DataSourceConnector } from '../../domain/source/types';
import type { TradeRepository } from '../../domain/trades/repository';
import { isMissed, isTaken } from '../../domain/trades/status';
import type { StandardTrade } from '../../domain/trades/types';
import { LineChart } from '../../ui/charts/LineChart';
import { ChartExport } from '../../ui/ChartExport';
import { PageHeader } from '../../ui/PageHeader';
import { fmtDate, fmtPct, fmtR, fmtWinRate, Icon, signTone, Stat } from '../../ui/primitives';
import { BreakdownTable } from '../performance/BreakdownTable';
import { AsrDialog, type AsrChart } from './AsrDialog';
import { DailyReviewPage } from './DailyReviewPage';
import { PageWindow } from '../../ui/PageWindow';
import { WeekEquity } from './WeekEquity';
import { addHabit, habitScore, habitsOn, loadHabits, saveHabits } from '../../domain/habits/habits';
import { loadMistakeLog, mistakePatterns } from '../../domain/review/mistakes';
import { MistakePatterns } from './MistakePatterns';
import { DaySummaries, DisciplinePanel, GapsPanel, MonthByMonth, PatternsPanel, PlanPanel, RepeatableTagsPanel, ScoreTrend, SubPanels, type FocusCandidate } from './CentreSections';
import { FocusAreas } from './FocusAreas';
import { MissedTradeCards, OpenTrade, RatingGapsPanel, TradeReviewCards } from './RatingReview';
import { detailFields, TradeDetail } from '../journal/JournalPage';
import { useTradeEditing } from './useTradeEditing';
import { AfterCharts, awaitingAfter } from './AfterCharts';
import { plainError } from '../../domain/plainError';
import { QuarterGapsPanel } from './QuarterGaps';
import type { PageStore } from '../../sources/http/pages';
import { ReflectionPanel, WeekChecklist, type WeekStep } from './WeeklyFlow';
import { RuleScorecard, YearBanner, YearReview } from './YearReview';
import { DecisionsPanel } from '../moments/DecisionsPanel';
import { PeriodForecast, useForecasts } from '../forecast/ForecastPanels';
import { forecastWeek } from '../../domain/forecast/forecast';
import type { ForecastAccess } from '../forecast/ForecastDialog';
import { EmotionInsights } from '../moments/EmotionInsights';
import { OldYouPanel } from '../moments/OldYouPanel';
import type { MomentServices } from '../moments/saveMoment';
import { decisionSummary, momentDay, oldYouLine, settleable, type Moment } from '../../domain/moments/moments';
import { activeFocusAreas, MAX_ACTIVE_FOCUS } from '../../domain/review/focus';

export interface ReviewPublishing {
  live: boolean;
  connector: DataSourceConnector;
  apiBase: string;
  sync: TradeSync;
}

export type ReviewTab = 'day' | ReviewPeriod | 'year';

const TABS = [
  { key: 'day', label: 'Daily', href: '#/review/day' },
  { key: 'week', label: 'Weekly', href: '#/review/week' },
  { key: 'month', label: 'Monthly', href: '#/review/month' },
  { key: 'quarter', label: 'Quarterly', href: '#/review/quarter' },
  { key: 'year', label: 'Yearly', href: '#/review/year' },
];

const todayIso = () => new Date().toLocaleDateString('en-CA');

function Delta({ value, unit, invert, vs = 'vs prior' }: { value: number | null; unit: 'R' | 'pts' | 'count'; invert?: boolean; vs?: string }) {
  if (value === null) return <span className="delta delta--flat">No prior data</span>;
  const r = Math.round(value * 100) / 100;
  const good = invert ? r < 0 : r > 0;
  const cls = r === 0 ? 'flat' : good ? 'up' : 'down';
  const text = unit === 'R' ? fmtR(r) : unit === 'pts' ? `${r > 0 ? '+' : r < 0 ? '\u2212' : ''}${Math.abs(r)} pts` : `${r > 0 ? '+' : r < 0 ? '\u2212' : ''}${Math.abs(r)}`;
  return <span className={`delta delta--${cls}`}>{text} {vs}</span>;
}

function TradeList({ title, trades }: { title: string; trades: StandardTrade[] }) {
  return (
    <section className="panel">
      <header className="panel__head">
        <h2 className="section-title">{title}</h2>
      </header>
      {trades.length === 0 ? (
        <p className="panel__body muted">None this period.</p>
      ) : (
        <ul className="list">
          {trades.map((t) => (
            <li key={t.id} className="list__item">
              <div className="list__main">
                <span className="strong">
                  {t.currency_pair} <span className="muted">· {t.setup}</span>
                </span>
                <span className="list__sub">{fmtDate(t.trade_date)}</span>
              </div>
              <span className={`num ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</span>
              {t.source.recordUrl && (
                <a className="icon-btn" href={t.source.recordUrl} target="_blank" rel="noreferrer" aria-label="Open in Notion">
                  <Icon name="external" size={14} />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TagList({ title, items, empty, tone = 'neutral' }: { title: string; items: [string, number][]; empty: string; tone?: TagTone }) {
  const max = Math.max(1, ...items.map((i) => i[1]));
  return (
    <div className={`tag-list tag-list--${tone}`}>
      <h3 className="label">{title}</h3>
      {items.length === 0 ? (
        <p className="muted small">{empty}</p>
      ) : (
        <ul>
          {items.map(([tag, n]) => (
            <li key={tag}>
              <span className="tag-list__name">{tag}</span>
              <span className="tag-list__bar" aria-hidden="true">
                <span style={{ width: `${(n / max) * 100}%` }} />
              </span>
              <span className="num">{n}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const rFormat = (v: number) => (v === 0 ? '0' : `${v > 0 ? '+' : ''}${Number(v.toFixed(2))}R`);

const HEADER = {
  title: 'Review',
  description: 'Your written review of a day, week, month, quarter or year. Daily reviews feed the weekly, monthly and quarterly ones.',
};
/** Weekly: five steps, the work first and the reading in the middle, one step on screen at a time. */
const WEEK_STEPS = [
  { label: 'Trades', keys: ['trades'] },
  { label: 'Skips', keys: ['decisions', 'missed'] },
  { label: 'The week', keys: ['metrics', 'equity', 'forecast', 'subs', 'setups', 'tags', 'disc', 'gaps'] },
  { label: 'Reflect', keys: ['reflection'] },
  { label: 'Next week', keys: ['focus', 'plan'] },
];
const PERIOD_ORDER = ['metrics', 'subs', 'forecast', 'oldyou', 'focus', 'opps', 'mistakes', 'emotions', 'details'];
/** Month and quarter: the supporting panels, folded under "Details". */
const DETAIL_ORDER = ['equity', 'disc', 'gaps', 'best', 'setups', 'tags', 'missed'];

const PLAN_HINT: Record<ReviewPeriod, string> = {
  week: 'The objectives you set last week. Assess each one: completed, carried forward or dropped.',
  month: 'The areas you are working on this month.',
  quarter: 'Your strategic objectives for the quarter.',
};

export type MomentsAccess = { services: MomentServices; open: (m: Moment | null, day?: string) => void };

export function ReviewPage(props: { trades: TradeRepository; period: ReviewTab; flow?: FlowRepository; daily: DailyRepository; plans: PlanRepository; publishing: ReviewPublishing; date?: string; moments?: MomentsAccess; forecasts?: ForecastAccess; pages?: PageStore }) {
  if (props.period === 'day') {
    return (
      <div className="page">
        <PageHeader title={HEADER.title} description={HEADER.description} tabs={TABS} activeTab="day" />
        <YearBanner />
        <DailyReviewPage trades={props.trades} flow={props.flow} daily={props.daily} publishing={props.publishing} date={props.date} moments={props.moments} forecasts={props.forecasts} />
      </div>
    );
  }
  if (props.period === 'year') {
    return (
      <div className="page">
        <PageHeader title={HEADER.title} description={HEADER.description} tabs={TABS} activeTab="year" />
        <YearReview trades={props.trades} />
      </div>
    );
  }
  return <PeriodReview {...props} period={props.period} />;
}

function PeriodReview({
  trades: repo,
  period,
  flow: flowRepo,
  daily: dailyRepo,
  plans,
  publishing,
  moments,
  forecasts,
  pages,
}: {
  trades: TradeRepository;
  period: ReviewPeriod;
  flow?: FlowRepository;
  daily: DailyRepository;
  plans: PlanRepository;
  publishing: ReviewPublishing;
  moments?: MomentsAccess;
  forecasts?: ForecastAccess;
  pages?: PageStore;
}) {
  const [momentList, setMomentList] = useState<Moment[]>([]);
  useEffect(() => void moments?.services.repo.list().then(setMomentList), [moments?.services.repo]);
  // Settling in the Decisions step updates the other Moment panels on the page straight away.
  const mergeMoments = (changed: Moment[]) => setMomentList((all) => [...all.filter((m) => !changed.some((c) => c.id === m.id)), ...changed]);
  const [reviews, setReviews] = useState<DailyReview[]>([]);
  const [planVersion, setPlanVersion] = useState(0);
  const [planSync, setPlanSync] = useState<string | null>(null);
  const sync = publishing.sync;
  useEffect(() => void dailyRepo.list().then(setReviews), [dailyRepo]);
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [flow, setFlow] = useState<FlowEntry[]>([]);
  const [asrOpen, setAsrOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  // A day's review opens over the week, like the other pop-out pages.
  const [openDay, setOpenDay] = useState<string | null>(null);
  // A trade opens over the review with its notes, photos and tags, as in the Journal.
  const [openTrade, setOpenTrade] = useState<string | null>(null);
  const equityRef = useRef<HTMLDivElement>(null);
  const oldYouRef = useRef<HTMLDivElement>(null);

  useEffect(() => void flowRepo?.list().then(setFlow), [flowRepo]);

  useEffect(() => {
    void repo.list().then((list) => {
      setAll(list);
      // Start on the current period, or the latest period with trades if this one is empty.
      const today = todayIso();
      const cur = periodRange(period, today);
      const latest = list.reduce((a, t) => (t.trade_date > a ? t.trade_date : a), '');
      const hasCurrent = list.some((t) => t.trade_date >= cur.start && t.trade_date <= cur.end);
      setAnchor(hasCurrent || !latest ? today : latest);
    });
  }, [repo, period]);

  // Log trade, here for adding a missed trade while reviewing.
  const lab = useContext(LessonsContext);
  const editing = useTradeEditing(period === 'week' ? all : null, setAll, {
    sync,
    connector: publishing.connector,
    live: publishing.live,
  });
  const [, setReflectionVersion] = useState(0);
  const [weekStep, setWeekStep] = useState(0);
  const [seenWeek, setSeenWeek] = useState('');

  const range = anchor ? periodRange(period, anchor) : null;
  const navRef = useRef<HTMLDivElement>(null);
  useSlide(navRef, range?.start ?? '');
  // An unfinished period is compared with the same number of days of the one before.
  const prevRange = anchor && range ? likeForLike(range, periodRange(period, shiftPeriod(period, anchor, -1)), todayIso()) : null;
  const inRange = (t: StandardTrade, r: { start: string; end: string }) => t.trade_date >= r.start && t.trade_date <= r.end;

  const taken = useMemo(() => (all && range ? all.filter((t) => isTaken(t) && inRange(t, range)) : []), [all, range?.start]); // eslint-disable-line react-hooks/exhaustive-deps
  const prevTaken = useMemo(() => (all && prevRange ? all.filter((t) => isTaken(t) && inRange(t, prevRange)) : []), [all, prevRange?.start]); // eslint-disable-line react-hooks/exhaustive-deps
  const missed = useMemo(() => (all && range ? all.filter((t) => isMissed(t) && inRange(t, range)) : []), [all, range?.start]); // eslint-disable-line react-hooks/exhaustive-deps
  const fc = useForecasts(forecasts, range?.start ?? '', range?.end ?? '');
  const forecastStats = useMemo(() => (fc.list && all ? forecastWeek(fc.list, all, momentList) : null), [fc.list, all, momentList]);
  const perf = useMemo(() => performance(taken), [taken]);
  const prev = useMemo(() => performance(prevTaken), [prevTaken]);
  const setups = useMemo(() => breakdown(taken, getDimension('setup')), [taken]);
  const tagSections = useMemo(() => tagSummary(taken, missed), [taken, missed]);

  const today = todayIso();
  const rows = useMemo(() => (range ? dayRows(range, taken, reviews, flow) : []), [range?.start, taken, reviews, flow]); // eslint-disable-line react-hooks/exhaustive-deps
  const panels = useMemo(
    () => (range && period !== 'week' ? subPanels(period, range, all?.filter((t) => isTaken(t)) ?? [], reviews, flow, today) : []),
    [range?.start, all, reviews, flow, period], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const months = useMemo(
    () => (range && period === 'month' ? monthByMonth(range, all?.filter((t) => isTaken(t)) ?? [], reviews, flow, plans.entries(), today) : []),
    [range?.start, all, reviews, flow, period, planVersion], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!all || !range || !anchor) return null;
  const disc = discipline(rows, today);
  // Your Today habits over the period so far, every day including weekends.
  const habitDays: string[] = [];
  for (let d = new Date(`${range.start}T00:00:00Z`); d.toISOString().slice(0, 10) <= (range.end < today ? range.end : today); d.setUTCDate(d.getUTCDate() + 1)) habitDays.push(d.toISOString().slice(0, 10));
  const habits = habitScore(loadHabits(), habitDays);
  const quality = tradeQuality(taken);
  const key = planKey(period, range.start);
  const nextKey = planKey(period, periodRange(period, shiftPeriod(period, anchor, 1)).start);
  void planVersion;
  const planItems = plans.get(key);
  const focusEntries = activeFocusAreas(plans.entries());
  const focusedSources = new Set(
    plans
      .entries()
      .filter((e) => e.item.source)
      .map((e) => e.item.source!),
  );
  const allTaken = all.filter((t) => isTaken(t));
  const addFocus = (c: FocusCandidate) => {
    if (
      focusEntries.length >= MAX_ACTIVE_FOCUS &&
      !window.confirm(`You already have ${focusEntries.length} active focus areas. We suggest no more than ${MAX_ACTIVE_FOCUS} at a time — add another anyway?`)
    )
      return;
    const monthKey = planKey('month', periodRange('month', today).start);
    const item: PlanItem = {
      id: `p${Date.now().toString(36)}`,
      text: c.label,
      status: 'open',
      source: c.source,
      goal: c.goal,
      start: today,
    };
    setPlan(monthKey)([...plans.get(monthKey), item]);
  };
  const closeFocus = (k: string, item: PlanItem, status: PlanItem['status']) => setPlan(k)(plans.get(k).map((x) => (x.id === item.id ? { ...x, status } : x)));

  const weekTrades = [...taken].sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  /** Publishing the weekly review closes the loop on every assessed trade. */
  const onPublished = () => {
    markPublished(key);
    for (const t of weekTrades) if (reviewState(t) === 'ready') editing.onEdit(t, { review_status: 'Reviewed' });
  };
  const nextItems = plans.get(nextKey);
  const setPlan = (k: string) => (items: PlanItem[]) => {
    const before = plans.get(k);
    plans.set(k, items);
    setPlanVersion((v) => v + 1);
    void pushPlans(k, before, items);
  };

  /** Mirror plan edits to the Trading Centre's Plans database. Failures leave the local copy intact. */
  const pushPlans = async (k: string, before: PlanItem[], after: PlanItem[]) => {
    const dataSourceId = centreTarget('plans');
    if (!publishing.live || !dataSourceId) return;
    const keyPeriod = k.slice(0, k.indexOf(':')) as ReviewPeriod;
    const start = k.slice(k.indexOf(':') + 1);
    const { end } = periodRange(keyPeriod, start);
    const changed = after.filter((i) => {
      const old = before.find((b) => b.id === i.id);
      return !old || old.text !== i.text || old.status !== i.status || !i.notion;
    });
    const removed = before.filter((b) => b.notion && !after.some((a) => a.id === b.id));
    try {
      let next = after;
      for (const item of changed) {
        const page = await syncPlanItem(publishing.apiBase, {
          dataSourceId,
          item,
          period: keyPeriod,
          start: item.start ?? start,
          end,
        });
        if (page.id && !item.notion) next = next.map((x) => (x.id === item.id ? { ...x, notion: { pageId: page.id, url: page.url } } : x));
      }
      for (const item of removed)
        await syncPlanItem(publishing.apiBase, {
          dataSourceId,
          item,
          period: keyPeriod,
          start,
          end,
          archive: true,
        });
      if (next !== after) {
        // Keep any edits made while the sync was in flight; only attach the new page ids.
        plans.set(
          k,
          plans.get(k).map((x) => next.find((n) => n.id === x.id && n.notion && !x.notion) ?? x),
        );
        setPlanVersion((v) => v + 1);
      }
      setPlanSync(null);
    } catch (e) {
      setPlanSync(plainError(e, 'Could not sync to Notion.'));
    }
  };
  const hasPrev = prevTaken.length > 0;
  const sorted = [...taken].sort((a, b) => b.result_r - a.result_r);
  const best = sorted.filter((t) => t.result_r > 0).slice(0, 3);
  const worst = [...sorted]
    .reverse()
    .filter((t) => t.result_r < 0)
    .slice(0, 3);
  const missedR = missed.filter((t) => t.result_r > 0).reduce((a, t) => a + t.result_r, 0);
  const noun = PERIOD_NOUN[period];
  const vs = prevRange?.days ? `vs first ${prevRange.days === 1 ? 'day' : `${prevRange.days} days`} of last ${noun}` : 'vs prior';
  const periodMoments = momentList.filter((m) => momentDay(m) >= range.start && momentDay(m) <= range.end);
  const decisions = decisionSummary(periodMoments.filter(settleable));
  const isCurrent = range.start <= todayIso() && todayIso() <= range.end;
  const potentialNet = perf.netR + missed.reduce((a, t) => a + t.result_r, 0);
  const asrCharts: AsrChart[] = [
    ...(taken.length
      ? [
          {
            key: 'equity',
            label: 'Equity curve',
            ref: equityRef,
            title: `Equity · ${range.label}`,
            subtitle: `Cumulative R · ${fmtR(perf.netR)}`,
          },
        ]
      : []),
    ...(period !== 'week' && periodMoments.some((m) => m.outcome === 'Good skip')
      ? [{ key: 'oldyou', label: 'You vs old you', ref: oldYouRef, title: `You vs old you · ${range.label}`, subtitle: oldYouLine(periodMoments.filter((m) => m.outcome === 'Good skip').length) }]
      : []),
  ];

  // A repeating mistake made into a Today habit or a line in this period's plan.
  const habitTitle = (tag: string) => `Avoid: ${tag}`;
  const planText = (tag: string) => `Fewer: ${tag}`;
  const mistakes = period !== 'week' && prevRange ? mistakePatterns(loadMistakeLog(), range, prevRange, all) : null;
  const habitNow = habitsOn(loadHabits(), today).map((h) => h.title);
  const mistakesDone = new Set(mistakes?.rows.filter((m) => habitNow.includes(habitTitle(m.tag)) || planItems.some((i) => i.text === planText(m.tag))).map((m) => m.tag));

  const focusPanel = (focusEntries.length > 0 || period === 'month') && <FocusAreas entries={focusEntries} trades={allTaken} today={today} onClose={closeFocus} />;
  const sections: Record<string, React.ReactNode> = {
    metrics: (
      <div className="metrics metrics--6">
        <Stat
          label="Net R"
          value={fmtR(perf.netR)}
          tone={perf.netR > 0 ? 'positive' : perf.netR < 0 ? 'negative' : undefined}
          foot={<Delta value={hasPrev ? perf.netR - prev.netR : null} unit="R" vs={vs} />}
        />
        <Stat
          label="Win rate"
          value={fmtWinRate(perf.winRate)}
          foot={<Delta value={hasPrev && perf.winRate !== null && prev.winRate !== null ? Math.round((perf.winRate - prev.winRate) * 100) : null} unit="pts" vs={vs} />}
        />
        <Stat label="Trades" value={perf.count} foot={<Delta value={hasPrev ? perf.count - prev.count : null} unit="count" vs={vs} />} />
        <Stat label="Profit factor" value={perf.profitFactor === null ? '—' : perf.profitFactor.toFixed(2)} foot={`Prior: ${prev.profitFactor === null ? '—' : prev.profitFactor.toFixed(2)}`} />
        <Stat label="Net P/L" value={fmtPct(perf.netPl)} tone={perf.netPl > 0 ? 'positive' : perf.netPl < 0 ? 'negative' : undefined} foot={`Expectancy ${fmtR(perf.avgR)}`} />
        <Stat
          label="Max drawdown"
          value={perf.maxDrawdownR ? `\u2212${perf.maxDrawdownR.toFixed(2)}R` : '0R'}
          tone={perf.maxDrawdownR ? 'negative' : undefined}
          foot={`Streaks ${perf.longestWinStreak}W / ${perf.longestLossStreak}L`}
        />
      </div>
    ),
    subs: (
      <>
        {period === 'week' && <DaySummaries rows={rows} today={today} onOpen={setOpenDay} />}
        {period === 'month' && <SubPanels title="Weeks" panels={panels} />}
        {period === 'month' && <MonthByMonth panels={months} current={range.start} onPick={setAnchor} />}
        {period === 'quarter' && <SubPanels title="Months" panels={panels} />}
      </>
    ),
    equity: period === 'week' ? (
      <WeekEquity taken={taken} missed={missed} moments={momentList} start={range.start} end={range.end} label={range.label} chartRef={equityRef} />
    ) : (
      <section className="panel">
        <header className="panel__head">
          <h2 className="section-title">Equity this {noun}</h2>
          <ChartExport target={equityRef} title={`Equity · ${range.label}`} subtitle={`Cumulative R · ${fmtR(perf.netR)}`} />
          <span className="panel__aside muted">{perf.tradingDays} trading days</span>
        </header>
        <div className="panel__body" ref={equityRef}>
          <LineChart
            height={220}
            series={[
              {
                key: 'r',
                label: 'Cumulative R',
                color: 'var(--chart-1)',
                points: dailyEquity(taken).map((p) => ({
                  date: p.date,
                  value: p.r,
                })),
              },
            ]}
            format={rFormat}
            ariaLabel={`Cumulative R for ${range.label}: ${fmtR(perf.netR)}`}
          />
        </div>
      </section>
    ),
    forecast: <PeriodForecast w={forecastStats} error={fc.error} />,
    disc: <DisciplinePanel d={disc} q={quality} habits={habits} />,
    trades: <>{period === 'week' && <TradeReviewCards trades={weekTrades} {...editing} />}</>,
    decisions: period === 'week' && moments && (
      <DecisionsPanel key={key} services={moments.services} start={range.start} end={range.end} onOpen={moments.open} onChange={mergeMoments} />
    ),
    oldyou: (
      <OldYouPanel dayR={new Map([...dailyStats(taken).values()].map((d) => [d.date, d.netR]))} moments={momentList} start={range.start} end={range.end} label={range.label} chartRef={oldYouRef} />
    ),
    emotions: period !== 'week' && <EmotionInsights moments={periodMoments} title={`Your skips by emotion this ${noun}`} />,
    gaps: (
      <>
        {period !== 'week' && <RatingGapsPanel trades={taken} />}
        {period !== 'week' && <ScoreTrend rows={rows} />}
        {period === 'quarter' && <PatternsPanel {...patterns(taken)} />}
        {period !== 'week' && <RepeatableTagsPanel tags={repeatableTags(taken, rows)} />}
      </>
    ),
    mistakes: mistakes && (
      <MistakePatterns
        {...mistakes}
        noun={noun}
        done={mistakesDone}
        onHabit={(tag) => {
          saveHabits(addHabit(loadHabits(), habitTitle(tag), today));
          setPlanVersion((v) => v + 1);
        }}
        onPlan={(tag) => setPlan(key)([...planItems, { id: `p${Date.now().toString(36)}`, text: planText(tag), status: 'open' }])}
      />
    ),
    opps: period === 'month' && (
      <div id="review-gaps">
        <GapsPanel g={opportunityGaps(taken, missed, rows, today)} onFocus={addFocus} focused={focusedSources} />
      </div>
    ),
    best: (
      <div className="grid-2">
        <TradeList title="Best trades" trades={best} />
        <TradeList title="Worst trades" trades={worst} />
      </div>
    ),
    setups: (
      <>
        {setups.length > 0 && (
          <section className="panel">
            <header className="panel__head">
              <h2 className="section-title">Setups this {noun}</h2>
            </header>
            <BreakdownTable rows={setups} label="Setup" lowSample={period !== 'week'} />
          </section>
        )}
      </>
    ),
    tags: (
      <section className="panel">
        <header className="panel__head">
          <div>
            <h2 className="section-title">Behaviour & tags</h2>
            <p className="section-sub">Mistakes include missed trades, so each one shows its full cost.</p>
          </div>
        </header>
        {tagSections.length === 0 ? (
          <p className="panel__body muted">No tags this {noun}. Add Behaviour, Technical or Psychology tags to your trades in Notion to see patterns here.</p>
        ) : (
          <div className="tag-lists">
            {tagSections.map((sec) => (
              <TagList key={sec.title} title={sec.title} tone={sec.tone} items={sec.items} empty="" />
            ))}
          </div>
        )}
      </section>
    ),
    missed: (
      <section className="panel">
        <header className="panel__head">
          <h2 className="section-title">Missed this {noun}</h2>
          {lab?.log && (
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => lab.log!({ trade_status: 'missed' })}>
              <Icon name="plus" size={14} /> Add missed trade
            </button>
          )}
          {missed.length > 0 && (
            <a className="link small" href="#/missed">
              Real vs missed equity <Icon name="arrowRight" size={12} />
            </a>
          )}
        </header>
        {missed.length === 0 ? (
          <p className="panel__body muted">No missed trades logged.</p>
        ) : (
          <div className="panel__body review-missed">
            <p>
              <strong>{missed.length}</strong> missed trade
              {missed.length === 1 ? '' : 's'} — <span className="num-gain">{fmtR(missedR)}</span> left on the table from would-be winners. Taking them all would
              have made {fmtR(potentialNet)} instead of {fmtR(perf.netR)}.
            </p>
          </div>
        )}
        {missed.length > 0 && <MissedTradeCards trades={[...missed].sort((a, b) => a.trade_date.localeCompare(b.trade_date))} live={publishing.live} {...editing} />}
      </section>
    ),
    plan: (
      <PlanPanel
        heading={PLAN_LABEL[period]}
        title={`${PLAN_LABEL[period]} this ${noun}`}
        hint={PLAN_HINT[period]}
        items={planItems}
        onChange={setPlan(key)}
        nextTitle={`${PLAN_LABEL[period]} for next ${noun}`}
        nextItems={nextItems}
        onNextChange={setPlan(nextKey)}
        onCarry={
          period === 'week'
            ? (id) => {
                const r = carryForward(planItems, nextItems, id);
                setPlan(key)(r.items);
                setPlan(nextKey)(r.next);
              }
            : undefined
        }
        syncNote={planSync ? <span className="num-loss">Notion sync failed: {planSync}</span> : centreTarget('plans') && publishing.live ? 'Synced to Plans in your Trading Centre.' : undefined}
      />
    ),
    reflection:
      period === 'week' ? (
        <ReflectionPanel
          key={key}
          planKey={key}
          questions={REFLECTION.week}
          onChange={() => setReflectionVersion((v) => v + 1)}
          trades={[...weekTrades, ...missed]}
          fromDaily={reviews.filter((r) => r.date >= range.start && r.date <= range.end).flatMap((r) => r.mistakes)}
        />
      ) : null,
  };
  const pendingTrades = weekTrades.filter((t) => reviewState(t) === 'pending').length;
  const openObjectives = planItems.filter((i) => i.text.trim() && i.status === 'open').length;
  const published = publishedReviews().has(key);
  const weekSteps: WeekStep[] = [
    { label: 'Trades', done: pendingTrades === 0, detail: weekTrades.length ? `${weekTrades.length - pendingTrades} of ${weekTrades.length}` : undefined },
    { label: 'Skips', done: decisions.settled === decisions.total, detail: decisions.total ? `${decisions.settled} of ${decisions.total}` : missed.length ? `${missed.length} missed` : undefined },
    // Nothing to tick here: done once you've looked at it this week.
    { label: 'The week', done: seenWeek === key || weekStep === 2 },
    { label: 'Reflect', done: reflected(loadReflection(key)) },
    { label: 'Next week', done: openObjectives === 0 && nextItems.some((i) => i.text.trim()), detail: openObjectives ? `${openObjectives} open` : undefined },
  ];
  const step = Math.min(weekStep, WEEK_STEPS.length - 1);
  const pickStep = (i: number) => {
    if (step === 2) setSeenWeek(key);
    setWeekStep(i);
    document.getElementById('week-steps')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const opened = all?.find((t) => t.id === openTrade);
  return (
    <OpenTrade.Provider value={(t) => setOpenTrade(t.id)}>
    <div className="page">
      <PageHeader title={HEADER.title} description={HEADER.description} tabs={TABS} activeTab={period} />
      <YearBanner />

      <div className="period-nav" ref={navRef}>
        <button className="icon-btn" aria-label={`Previous ${noun}`} onClick={() => setAnchor(shiftPeriod(period, anchor, -1))}>
          <Icon name="chevronRight" className="flip-x" />
        </button>
        <h2 className="period-nav__label" data-slide>{range.label}</h2>
        <button className="icon-btn" aria-label={`Next ${noun}`} onClick={() => setAnchor(shiftPeriod(period, anchor, 1))}>
          <Icon name="chevronRight" />
        </button>
        {!isCurrent && (
          <button className="btn btn--sm btn--ghost btn--appear" onClick={() => setAnchor(todayIso())}>
            This {noun}
          </button>
        )}
        <button className="btn btn--sm btn--ghost" aria-expanded={archiveOpen} onClick={() => setArchiveOpen((o) => !o)}>
          <Icon name="layers" size={14} /> Previous
        </button>
        {period !== 'week' && (taken.length > 0 || missed.length > 0) && (
          <div className="period-nav__actions">
            <button className="btn btn--sm btn--primary" onClick={() => setAsrOpen(true)}>
              <Icon name="send" size={14} /> Create review page
            </button>
          </div>
        )}
      </div>

      {archiveOpen && (
        <ReviewArchive
          period={period}
          trades={all}
          current={range.start}
          onPick={(start) => {
            setAnchor(start);
            setArchiveOpen(false);
          }}
        />
      )}

      <PageWindow
        open={!!openDay}
        title="Daily review"
        onClose={() => {
          setOpenDay(null);
          void dailyRepo.list().then(setReviews);
        }}
      >
        {openDay && <DailyReviewPage key={openDay} trades={repo} flow={flowRepo} daily={dailyRepo} publishing={publishing} date={openDay} moments={moments} forecasts={forecasts} />}
      </PageWindow>
      {opened && (
        <PageWindow open title={`${opened.currency_pair} · ${opened.setup} · ${fmtDate(opened.trade_date)}`} onClose={() => setOpenTrade(null)}>
          <div className="moment-page trade-page">
            <TradeDetail t={opened} live={publishing.live} sync={sync} editing={editing} trades={all ?? []} reload={() => void repo.list().then(setAll)} fields={detailFields(all ?? [])} />
          </div>
        </PageWindow>
      )}
      <AsrDialog
        open={asrOpen}
        onClose={() => setAsrOpen(false)}
        onPublished={period === 'week' ? onPublished : undefined}
        live={publishing.live}
        connector={publishing.connector}
        apiBase={publishing.apiBase}
        periodLabel={range.label}
        charts={asrCharts}
        build={(images) =>
          buildAsr({
            period,
            range,
            taken,
            prevTaken,
            missed,
            flow,
            images,
            moments: periodMoments,
            forecast: forecastStats ?? undefined,
            daily: reviews,
            plan: planItems,
            nextPlan: nextItems,
            months,
            today,
            reflection: period === 'week' ? loadReflection(key) : undefined,
          })
        }
      />

      {period === 'quarter' && pages && <QuarterGapsPanel store={pages} start={range.start} end={range.end} />}
      {period === 'quarter' && <RuleScorecard trades={[...taken, ...missed]} />}
      {taken.length === 0 && missed.length === 0 ? (
        <>
          {focusPanel}
          <div className="empty-state panel">
          <h2 className="section-title">No trades this {noun}</h2>
          <p className="muted">Use the arrows to step to a {noun} with trades.</p>
          </div>
        </>
      ) : (
        <>
          {period === 'week' && <WeekChecklist weekKey={key} steps={weekSteps} active={step} onPick={pickStep} published={published} onPublish={() => setAsrOpen(true)} />}
          {period === 'week' && step === 0 && all && (
            <AfterCharts key={key} weekly trades={awaitingAfter(all, range.start, [range.end, new Date(Date.now() - 864e5).toLocaleDateString('en-CA')].sort()[0], true)} live={publishing.live} onEdit={editing.onEdit} />
          )}
          {period === 'week' && step === 1 && decisions.total === 0 && missed.length === 0 && <p className="panel muted week-empty">No skipped or missed trades this week.</p>}
          {(period === 'week' ? WEEK_STEPS[step].keys : PERIOD_ORDER).map((k) => (
            <Fragment key={k}>
              {k === 'focus' ? (
                focusPanel
              ) : k === 'details' ? (
                <details className="review-details">
                  <summary>Details: equity, discipline, ratings, best and worst trades, setups, tags and missed trades</summary>
                  {DETAIL_ORDER.map((d) => (
                    <Fragment key={d}>{sections[d]}</Fragment>
                  ))}
                </details>
              ) : (
                sections[k]
              )}
            </Fragment>
          ))}
          {period === 'week' && step < WEEK_STEPS.length - 1 && (
            <div className="week-next">
              {step > 0 && (
                <button className="btn btn--ghost" onClick={() => pickStep(step - 1)}>
                  Back
                </button>
              )}
              <button className="btn btn--primary" onClick={() => pickStep(step + 1)}>
                Next: {WEEK_STEPS[step + 1].label}
              </button>
            </div>
          )}
          {period === 'week' && step === WEEK_STEPS.length - 1 && (
            <section className="panel review-generate">
              <div>
                <h2 className="section-title">Weekly review page</h2>
                <p className="section-sub">Every trade and missed trade as a dropdown with its before vs after, plus your stats, objectives and reflection, as one page in Notion.</p>
              </div>
              <button className="btn btn--primary" onClick={() => setAsrOpen(true)}>
                <Icon name="send" size={14} /> {published ? 'Create again' : 'Create review page'}
              </button>
            </section>
          )}
        </>
      )}

      {!(period === 'week' && (taken.length > 0 || missed.length > 0)) && sections.plan}
    </div>
    </OpenTrade.Provider>
  );
}

/** "Previous": every period of this year so far, so past reviews are one tap away. Built from trades and the reviewed/published marks already kept. */
function ReviewArchive({ period, trades, current, onPick }: { period: ReviewPeriod; trades: StandardTrade[]; current: string; onPick: (start: string) => void }) {
  const list = pastPeriods(period, todayIso(), trades.filter(isTaken));
  const done = period === 'week' ? reviewedWeeks() : publishedReviews();
  return (
    <section className="panel review-archive" aria-label={`Previous ${PERIOD_NOUN[period]}s`}>
      <ul>
        {list.map((p) => (
          <li key={p.start}>
            <button className="review-archive__row" aria-current={p.start === current || undefined} onClick={() => onPick(p.start)}>
              <span className="review-archive__label">{p.label}</span>
              <span className="muted small">{p.trades ? `${p.trades} trade${p.trades === 1 ? '' : 's'}` : 'No trades'}</span>
              <span className={`num ${signTone(p.netR)}`}>{p.trades ? fmtR(p.netR) : '—'}</span>
              <span className="review-archive__state">{done.has(planKey(period, p.start)) ? <><Icon name="check" size={12} /> {period === 'week' ? 'Reviewed' : 'Page made'}</> : null}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
