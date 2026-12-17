import { useSlide } from '../../ui/motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { dailyFlow, type FlowEntry, type FlowRepository } from '../../domain/flow/flow';
import { dayRows } from '../../domain/review/centre';
import { ASR_STEPS, DAILY_TAGS, emptyDaily, hasContent, type DailyRepository, type DailyReview, type PairReview } from '../../domain/review/daily';
import { AfterCharts, awaitingAfter } from './AfterCharts';
import type { SourceDataset } from '../../domain/source/types';
import type { TradeRepository } from '../../domain/trades/repository';
import { isBacktest, isMissed, isTaken } from '../../domain/trades/status';
import type { StandardTrade } from '../../domain/trades/types';
import { periodRange } from '../../domain/analytics/review';
import { syncDailyReview } from '../../sources/http/reviewPublisher';
import { centreTarget } from '../../domain/centre/settings';
import { fmtR, Icon, signTone, Spinner } from '../../ui/primitives';
import { TagPicker } from '../../ui/TagPicker';
import { plainError } from '../../domain/plainError';
import type { MomentsAccess, ReviewPublishing } from './ReviewPage';
import type { Moment } from '../../domain/moments/moments';
import { DayMoments } from '../moments/DayMoments';
import { DayForecast, ShareButton } from '../forecast/ForecastPanels';
import { pairOutcome } from '../../domain/forecast/forecast';
import { ALL_SECTIONS, sharedDay, type DaySections } from '../../domain/review/sharedDay';
import type { ForecastAccess } from '../forecast/ForecastDialog';
import { TradeCards } from './RatingReview';
import { useTradeEditing } from './useTradeEditing';
import { NotesEditor } from '../../ui/NotesEditor';
import { reviewState } from '../../domain/review/tradeReview';
import { StepBar, type WeekStep } from './WeeklyFlow';

const DAY = 86_400_000;
const TARGET_KEY = 'tradelens.daily.target.v1';
const SYNC_KEY = 'tradelens.daily.sync.v1';
const SECTIONS_KEY = 'tradelens.daily.shareSections.v1';
const SECTION_LABEL: Record<keyof DaySections, string> = { trades: 'Trades', missed: 'Missed', psych: 'Wins, mistakes & emotions', notes: 'Notes & lesson' };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const todayIso = () => new Date().toLocaleDateString('en-CA'); // your own calendar day, not UTC's
const longFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });

/** Next/previous weekday. */
function stepDay(date: string, dir: 1 | -1) {
  let d = new Date(`${date}T00:00:00Z`);
  do d = new Date(d.getTime() + dir * DAY);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return iso(d);
}
const stepCalendarDay = (date: string) => iso(new Date(new Date(`${date}T00:00:00Z`).getTime() + DAY));
function lastWeekday(date: string) {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 || d === 6 ? stepDay(date, -1) : date;
}
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* optional */
  }
};

/** Saves a day's review here, then to Notion when a Daily ASR database is set, as the page's autosave does. */
export async function saveDaily(repo: DailyRepository, entry: DailyReview, publishing: Pick<ReviewPublishing, 'live' | 'apiBase'>) {
  const saved: DailyReview = { ...entry, updatedAt: new Date().toISOString() };
  await repo.save(saved);
  const dest = publishing.live ? (centreTarget('daily') ?? ((read(SYNC_KEY) ?? '0') === '1' ? (read(TARGET_KEY) ?? '') : '')) : '';
  if (dest) await syncDailyReview(publishing.apiBase, { dataSourceId: dest, entry: saved });
}

function ScorePicker({ label, value, onChange, hint }: { label: string; value: number | null; onChange: (v: number | null) => void; hint?: React.ReactNode }) {
  return (
    <div className="daily-field">
      <div className="daily-field__head">
        <span className="label">{label}</span>
        <span className="daily-field__value">{value === null ? 'Not rated' : `${value} / 10`}</span>
      </div>
      <div className="score-picker" role="radiogroup" aria-label={label}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            role="radio"
            aria-checked={value === n}
            className={`score-picker__btn ${value === n ? 'is-active' : ''} ${value !== null && n <= value ? 'is-filled' : ''} score-picker__btn--${n >= 8 ? 'high' : n >= 5 ? 'medium' : 'low'}`}
            onClick={() => onChange(value === n ? null : n)}
          >
            {n}
          </button>
        ))}
      </div>
      {hint && <div className="daily-field__hint">{hint}</div>}
    </div>
  );
}

function TextField({ label, placeholder, value, onChange, bodyId }: { label: string; placeholder: string; value: string | null; onChange: (v: string | null) => void; bodyId: string }) {
  return (
    <div className="daily-field">
      <span className="label">{label}</span>
      <NotesEditor bodyId={bodyId} text={value} placeholder={placeholder} onChange={(v) => onChange(v.trim() ? v : null)} />
    </div>
  );
}


const STEP_HINT = [
  'How well you executed, and how in-flow you felt.',
  'Tap what went well, what went wrong and how you felt.',
  'What you saw, what you decided and the one lesson for tomorrow.',
];

type SyncState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved'; url?: string; local: boolean } | { kind: 'error'; message: string };

export function DailyReviewPage({
  trades: tradeRepo,
  flow: flowRepo,
  daily: dailyRepo,
  publishing,
  date: routeDate,
  moments,
  forecasts,
}: {
  trades: TradeRepository;
  flow?: FlowRepository;
  daily: DailyRepository;
  publishing: ReviewPublishing;
  date?: string;
  moments?: MomentsAccess;
  forecasts?: ForecastAccess;
}) {
  const [date, setDay] = useState(() => routeDate ?? lastWeekday(todayIso()));
  const navRef = useRef<HTMLDivElement>(null);
  useSlide(navRef, date);
  // The day in four short steps, like the weekly review; every change still saves as you go.
  const [step, setStep] = useState(0);
  const stepsRef = useRef<HTMLDivElement>(null);
  useSlide(stepsRef, String(step));
  // Keep the day in the address, so it survives the page refreshing after a Moment is saved.
  const setDate = (d: string) => {
    setDay(d);
    location.hash = `#/review/day/${d}`;
  };
  const [trades, setTrades] = useState<StandardTrade[] | null>(null);
  const [flow, setFlow] = useState<FlowEntry[]>([]);
  const [reviews, setReviews] = useState<DailyReview[]>([]);
  const [entry, setEntry] = useState<DailyReview>(() => emptyDaily(date));
  const [dirty, setDirty] = useState(false);
  // Goes up each time a day is read in, so the notes editors start again from it.
  const [loads, setLoads] = useState(0);
  const [sync, setSync] = useState<SyncState>({ kind: 'idle' });
  // Default to syncing when the Trading Centre has a Daily ASR database, unless the user turned it off.
  const [toNotion, setToNotion] = useState(() => (read(SYNC_KEY) ?? (centreTarget('daily') ? '1' : '0')) === '1');
  const [target, setTarget] = useState(() => read(TARGET_KEY) ?? centreTarget('daily') ?? '');
  const [datasets, setDatasets] = useState<SourceDataset[] | null>(null);
  // The Trading Centre's Daily ASR database is used automatically; otherwise the user picks one.
  const centreDaily = centreTarget('daily');
  const notionTarget = publishing.live ? (centreDaily ?? (toNotion ? target : '')) : '';

  useEffect(() => void tradeRepo.list().then(setTrades), [tradeRepo]);
  const nextDay = stepDay(date, 1);
  const [momentList, setMomentList] = useState<Moment[]>([]);
  useEffect(() => void moments?.services.repo.list().then(setMomentList), [moments?.services.repo]);
  const editing = useTradeEditing(trades, setTrades, { sync: publishing.sync, connector: publishing.connector, live: publishing.live });
  useEffect(() => void flowRepo?.list().then(setFlow), [flowRepo]);
  useEffect(() => void dailyRepo.list().then(setReviews), [dailyRepo]);
  useEffect(() => {
    if (routeDate) setDay(routeDate);
  }, [routeDate]);
  useEffect(() => setStep(0), [date]);
  useEffect(() => {
    flushRef.current(); // Leaving a day with an edit not yet autosaved: save it first.
    void dailyRepo.get(date).then((e) => {
      setEntry(e ?? emptyDaily(date));
      setLoads((n) => n + 1);
      setDirty(false);
      setSync({ kind: 'idle' });
    });
  }, [dailyRepo, date]);
  useEffect(() => {
    if (!publishing.live || centreDaily || !toNotion || datasets) return;
    publishing.connector
      .listDatasets()
      .then((list) => {
        setDatasets(list);
        // A remembered database that is no longer shared (e.g. last year's) can't be written to: pick again.
        if (!target || !list.some((d) => d.id === target)) {
          const guess = list.find((d) => /daily/i.test(d.name) && /asr|review/i.test(d.name)) ?? list.find((d) => /daily/i.test(d.name));
          setTarget(guess?.id ?? '');
        }
      })
      .catch(() => setDatasets([]));
  }, [publishing, toNotion, datasets, target]);

  const dayTrades = useMemo(() => (trades ?? []).filter((t) => t.trade_date === date && !isBacktest(t)), [trades, date]);
  const taken = dayTrades.filter((t) => isTaken(t));
  const missed = dayTrades.filter(isMissed);
  const checkins = useMemo(() => flow.filter((e) => e.date === date).sort((a, b) => (a.timeOfDay ?? '').localeCompare(b.timeOfDay ?? '')), [flow, date]);
  const flowAvg = dailyFlow(checkins).get(date)?.avg ?? null;
  const week = periodRange('week', date);
  const weekRows = useMemo(
    () => dayRows(week, (trades ?? []).filter((t) => isTaken(t)), reviews.map((r) => (r.date === entry.date ? entry : r)), flow),
    [week.start, trades, reviews, entry, flow], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const usedTags = (key: 'wins' | 'mistakes' | 'emotions') => [...new Set([...DAILY_TAGS[key], ...reviews.flatMap((r) => r[key])])];

  const update = (patch: Partial<DailyReview>) => {
    setEntry((e) => ({ ...e, ...patch }));
    edits.current += 1;
    setDirty(true);
    setSync({ kind: 'idle' });
  };

  // Autosave: saves run one at a time, and an edit made during a save keeps the entry dirty for the next one.
  const edits = useRef(0);
  const latest = useRef({ entry, dirty, notionTarget });
  latest.current = { entry, dirty, notionTarget };
  const queue = useRef(Promise.resolve());
  const save = () =>
    (queue.current = queue.current.then(async () => {
      const { entry: current, notionTarget: dest } = latest.current;
      const version = edits.current;
      const saved: DailyReview = { ...current, updatedAt: new Date().toISOString() };
      setSync({ kind: 'saving' });
      try {
        await dailyRepo.save(saved);
        setReviews(await dailyRepo.list());
        if (edits.current === version) setDirty(false);
        if (dest) {
          if (!centreDaily) write(TARGET_KEY, dest);
          const page = await syncDailyReview(publishing.apiBase, { dataSourceId: dest, entry: saved });
          setSync({ kind: 'saved', url: page.url, local: false });
        } else setSync({ kind: 'saved', local: true });
      } catch (e) {
        setSync({ kind: 'error', message: plainError(e, 'Could not save.') });
      }
    }));
  const flushRef = useRef(() => {});
  flushRef.current = () => {
    if (latest.current.dirty) void save();
  };
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => void save(), 1500);
    return () => clearTimeout(t);
  }, [entry, dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => flushRef.current(), []);

  // Hooks above this line only: the page returns early while trades load.
  // Publish to web: a read-only snapshot of this day, with the sections you choose.
  const [shared, setShared] = useState<boolean | null>(null);
  const [sections, setSections] = useState<DaySections>(() => ({ ...ALL_SECTIONS, ...JSON.parse(read(SECTIONS_KEY) ?? '{}') }));
  useEffect(() => {
    if (!publishing.live) return;
    let live = true;
    setShared(null);
    fetch(`/api/day-share?date=${date}`).then((r) => r.json()).then((b: { path?: string }) => live && setShared(!!b.path), () => live && setShared(false));
    return () => void (live = false);
  }, [date, publishing.live]);
  if (!trades) return null;
  const isToday = date === todayIso();
  const shareDay = async (on: boolean) => {
    if (on && dirty) await save();
    const fc = on && forecasts ? ((await forecasts.store.list(date, date, true).catch(() => []))[0]?.pairs ?? []) : [];
    const forecast = fc.map((p) => ({ pair: p.pair, bias: p.bias, setups: p.setups, outcome: date > todayIso() ? null : pairOutcome(p, date, trades ?? [], momentList) }));
    const res = await fetch('/api/day-share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date, on, ...(on && { day: sharedDay(date, taken, missed, entry, forecast, sections) }) }) });
    const body = (await res.json().catch(() => ({}))) as { path?: string; error?: { message?: string } };
    if (!res.ok) throw new Error(body.error?.message ?? `Couldn't publish (HTTP ${res.status}).`);
    return body;
  };
  const toggleSection = (k: keyof DaySections) =>
    setSections((s) => {
      const next = { ...s, [k]: !s[k] };
      write(SECTIONS_KEY, JSON.stringify(next));
      return next;
    });
  const pending = taken.filter((t) => reviewState(t) === 'pending').length;
  const daySteps: WeekStep[] = [
    { label: 'Trades', done: pending === 0, detail: taken.length ? `${taken.length - pending} of ${taken.length}` : undefined },
    ...ASR_STEPS.map((st) => ({ label: st.title, done: st.done(entry) })),
  ];

  return (
    <>
      <div className="period-nav" ref={navRef}>
        <button className="icon-btn" aria-label="Previous trading day" onClick={() => setDate(stepDay(date, -1))}>
          <Icon name="chevronRight" className="flip-x" />
        </button>
        <h2 className="period-nav__label" data-slide>{longFmt.format(new Date(`${date}T00:00:00Z`))}</h2>
        <button className="icon-btn" aria-label="Next trading day" onClick={() => setDate(stepDay(date, 1))}>
          <Icon name="chevronRight" />
        </button>
        {!isToday && (
          <button className="btn btn--sm btn--ghost btn--appear" onClick={() => setDate(lastWeekday(todayIso()))}>
            Today
          </button>
        )}
        {shared !== null && (
          <span className="period-nav__share">
            <ShareButton key={date} share={shareDay} published={shared} what="day (publish again to update it)">
              <fieldset className="share-sections">
                <legend className="label">Visitors see the scores, R and forecast, plus</legend>
                {(Object.keys(SECTION_LABEL) as (keyof DaySections)[]).map((k) => (
                  <label key={k}>
                    <input type="checkbox" checked={sections[k]} onChange={() => toggleSection(k)} /> {SECTION_LABEL[k]}
                  </label>
                ))}
              </fieldset>
            </ShareButton>
          </span>
        )}
      </div>

      <nav className="week-strip" aria-label="This week">
        {weekRows.map((r) => (
          <button key={r.date} className={`week-strip__day ${r.date === date ? 'is-active' : ''}`} onClick={() => setDate(r.date)}>
            <span className="week-strip__name">{shortFmt.format(new Date(`${r.date}T00:00:00Z`))}</span>
            <span className={`week-strip__r ${signTone(r.stats.netR)}`}>{r.trades.length ? fmtR(r.stats.netR) : '—'}</span>
            <span className={`week-strip__dot ${r.review && hasContent(r.review) ? 'is-logged' : ''}`} title={r.review ? 'Daily review written' : 'No daily review'} />
          </button>
        ))}
      </nav>

      <StepBar label="Daily review steps" steps={daySteps} active={step} onPick={setStep} />

      <div className="daily-step" ref={stepsRef}>
        <div className="daily-step__body" data-slide>
          {step === 0 && (
            <>
              {forecasts && (
                <DayForecast
                  access={forecasts}
                  date={date}
                  trades={trades}
                  moments={momentList}
                  review={(p, o) => {
                    if (!o) return null; // A day still ahead: nothing has happened yet.
                    const cur = entry.pairs?.[p.pair] ?? {};
                    const set = (k: keyof PairReview) => (v: string | null) => update({ pairs: { ...entry.pairs, [p.pair]: { ...cur, [k]: v } } });
                    const id = (k: string) => `daily:${date}:pair:${p.pair}:${k}`;
                    return (
                      <div className="forecast-list__review">
                        <TextField label="What actually happened" placeholder="How price moved, and paste the chart." value={cur.happened ?? null} onChange={set('happened')} key={`h-${loads}`} bodyId={id('happened')} />
                        {(o.kind === 'missed' || o.kind === 'none') && (
                          <TextField label="How did I miss it?" placeholder="What you forecast, what happened, and why you weren't in." value={cur.missed ?? null} onChange={set('missed')} key={`m-${loads}`} bodyId={id('missed')} />
                        )}
                        <TextField label="For tomorrow" placeholder="What to look for next session." value={cur.tomorrow ?? null} onChange={set('tomorrow')} key={`t-${loads}`} bodyId={id('tomorrow')} />
                      </div>
                    );
                  }}
                />
              )}
              <AfterCharts key={date} trades={awaitingAfter(trades, stepDay(stepDay(date, -1), -1), stepDay(date, -1))} live={publishing.live} onEdit={editing.onEdit} />
              {moments && <DayMoments repo={moments.services.repo} trades={trades} day={date} onOpen={(m) => moments.open(m)} onNew={() => moments.open(null, date === todayIso() ? undefined : date)} />}
              {taken.length > 0 ? (
                <section className="panel">
                  <header className="panel__head">
                    <div>
                      <h2 className="section-title">Assess {isToday ? "today's" : "the day's"} trades</h2>
                      <p className="section-sub">Tag what happened, re-rate each trade and note the lesson while it's fresh.</p>
                    </div>
                  </header>
                  <TradeCards trades={taken} {...editing} />
                </section>
              ) : (
                <p className="panel muted week-empty">No trades taken {isToday ? 'yet today' : 'this day'}.</p>
              )}
              {missed.length > 0 && (
                <section className="panel">
                  <header className="panel__head">
                    <div>
                      <h3 className="section-title">Missed</h3>
                      <p className="section-sub">Shown for context; they don't count towards Net R.</p>
                    </div>
                  </header>
                  <ul className="list">
                    {missed.map((t) => (
                      <li key={t.id} className="list__item">
                        <span className="list__main strong">
                          {t.currency_pair} <span className="muted">· {t.setup}</span>
                        </span>
                        <span className="num muted">{fmtR(t.result_r)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}

          {step > 0 && (
            <section className="panel daily-form">
              <header className="panel__head">
                <div>
                  <h2 className="section-title">{ASR_STEPS[step - 1].title}</h2>
                  <p className="section-sub">{STEP_HINT[step - 1]}</p>
                </div>
                {entry.source?.recordUrl && (
                  <a className="link small" href={entry.source.recordUrl} target="_blank" rel="noreferrer">
                    In Notion <Icon name="external" size={12} />
                  </a>
                )}
              </header>
              <div className="daily-form__body">
                {step === 1 && (
                  <>
                    <div className="daily-scores">
                      <ScorePicker label="Performance score" value={entry.performanceScore} onChange={(v) => update({ performanceScore: v })} hint="How well did you execute your plan, regardless of P/L?" />
                      <ScorePicker
                        label="Daily flow score"
                        value={entry.flowScore}
                        onChange={(v) => update({ flowScore: v })}
                        hint={
                          flowAvg !== null ? (
                            <>
                              Check-in average today: <strong>{flowAvg}</strong> ({checkins.length} check-in{checkins.length === 1 ? '' : 's'}){' '}
                              {entry.flowScore === null && (
                                <button className="link small" onClick={() => update({ flowScore: Math.round(flowAvg) })}>
                                  Use
                                </button>
                              )}
                            </>
                          ) : (
                            'Overall, how in-flow did you feel today?'
                          )
                        }
                      />
                    </div>
                    {checkins.length > 0 && (
                      <ul className="list">
                        {checkins.map((c) => (
                          <li key={c.id} className="list__item">
                            <div className="list__main">
                              <span className="strong">{c.timeOfDay ?? 'Check-in'}</span>
                              <span className="list__sub">{[...c.positive, ...c.negative].join(' · ') || '—'}</span>
                            </div>
                            <span className="num">{c.score}/10</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {checkins.length === 0 && isToday && <p className="small muted">Check in through the day from Today on the Dashboard; the average shows here.</p>}
                  </>
                )}
                {step === 2 && (
                  <>
                    <TagPicker label="Wins" tone="gain" options={usedTags('wins')} value={entry.wins} onChange={(v) => update({ wins: v })} />
                    <TagPicker label="Mistakes" tone="loss" options={usedTags('mistakes')} value={entry.mistakes} onChange={(v) => update({ mistakes: v })} />
                    <TagPicker label="Emotions" tone="neutral" options={usedTags('emotions')} value={entry.emotions} onChange={(v) => update({ emotions: v })} />
                  </>
                )}
                {step === 3 && (
                  <>
                    <TextField label="Observations" placeholder="What did you notice in the market, and in yourself?" value={entry.observations} onChange={(v) => update({ observations: v })} key={`observations-${loads}`} bodyId={`daily:${date}:observations`} />
                    <TextField label="Decisions" placeholder="Key decisions today and why (including trades you didn't take)." value={entry.decisions} onChange={(v) => update({ decisions: v })} key={`decisions-${loads}`} bodyId={`daily:${date}:decisions`} />
                    <TextField label="Lesson" placeholder="The one thing to carry into tomorrow." value={entry.lesson} onChange={(v) => update({ lesson: v })} key={`lesson-${loads}`} bodyId={`daily:${date}:lesson`} />
                  </>
                )}
              </div>
            </section>
          )}
        </div>

        <div className="week-next">
          {step > 0 && (
            <button className="btn btn--ghost" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          {step < daySteps.length - 1 ? (
            <button className="btn btn--primary" onClick={() => setStep(step + 1)}>
              Next: {daySteps[step + 1].label}
            </button>
          ) : (
            forecasts &&
            nextDay >= todayIso() && (
              <button className="btn btn--primary" onClick={() => forecasts.open(nextDay)}>
                Forecast {nextDay === stepCalendarDay(date) ? 'tomorrow' : shortFmt.format(new Date(`${nextDay}T00:00:00Z`))}
              </button>
            )
          )}
        </div>
      </div>

      <footer className="daily-form__foot daily-save">
        {publishing.live && centreDaily ? (
          <span className="muted small">Saves as you go, to Tradelens and your Daily reviews database in Notion.</span>
        ) : publishing.live ? (
          <div className="daily-sync">
            <label className="check">
              <input
                type="checkbox"
                checked={toNotion}
                onChange={(e) => {
                  setToNotion(e.target.checked);
                  write(SYNC_KEY, e.target.checked ? '1' : '0');
                }}
              />
              Also save to Notion
            </label>
            {toNotion && (
              <span className="select select--sm">
                <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Daily reviews database">
                  <option value="">{datasets ? 'Choose database…' : 'Loading…'}</option>
                  {datasets?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <Icon name="chevronDown" size={12} className="select__chevron" />
              </span>
            )}
          </div>
        ) : (
          <span className="muted small">Saves as you go in Tradelens. Connect Notion to also sync to a Daily reviews database.</span>
        )}
        <div className="daily-form__actions">
          {sync.kind === 'saved' && (
            <span className="small num-gain is-saved" role="status">
              <Icon name="check" size={12} /> Saved{!sync.local && ' · synced to Notion'}{' '}
              {sync.url && (
                <a className="link" href={sync.url} target="_blank" rel="noreferrer">
                  Open
                </a>
              )}
            </span>
          )}
          {sync.kind === 'saving' && (
            <span className="small muted" role="status">
              <Spinner /> Saving…
            </span>
          )}
          {sync.kind === 'error' && (
            <>
              <span className="small num-loss" role="alert">
                {sync.message}
              </span>
              <button className="btn btn--sm btn--ghost" onClick={() => void save()}>
                Try again
              </button>
            </>
          )}
        </div>
      </footer>
    </>
  );
}
