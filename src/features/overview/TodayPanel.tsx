import { pulse } from '../../ui/motion';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { loadTodayRows, moveRow, saveTodayRows, TODAY_ROW_LABEL, TODAY_ROWS, type TodayRow } from '../../domain/review/todayRows';
import { createPortal } from 'react-dom';
import type { LocalStorageRows } from '../../domain/centre/playbook';
import type { Forecast } from '../../domain/forecast/forecast';
import { journalLink } from '../../domain/journal/journalQuery';
import { momentLabel, momentsOn, momentTime, type Moment } from '../../domain/moments/moments';
import { DAILY_TAGS, emptyDaily, hasContent, type DailyRepository, type DailyReview } from '../../domain/review/daily';
import { dayChecklist, needsReflection, reviewDaySteps, type DayRow } from '../../domain/review/today';
import type { StandardTrade } from '../../domain/trades/types';
import { fmtR, Icon, signTone } from '../../ui/primitives';
import type { ForecastAccess } from '../forecast/ForecastDialog';
import { saveDaily } from '../review/DailyReviewPage';
import { habitsOn, loadHabits, saveHabits, type Habits } from '../../domain/habits/habits';
import { HabitsList } from './HabitsList';
import { FlowCheckIn } from '../review/FlowCheckIn';
import { dailyFlow, type FlowEntry, type FlowRepository } from '../../domain/flow/flow';
import type { TradeSync } from '../../domain/trades/writeback';

type Group = 'wins' | 'mistakes' | 'emotions';
const GROUPS: Group[] = ['wins', 'mistakes', 'emotions'];
const CACHE = 'tradelens.today.forecast.v1';
const cached = (today: string): Forecast | null | undefined => {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE) ?? 'null');
    return c?.date === today ? c.forecast : undefined;
  } catch {
    return undefined;
  }
};

const ICONS = {
  forecast: 'M3 17l5-5 4 4 8-9M15 7h5v5',
  moment: 'M12 20a8 8 0 100-16 8 8 0 000 16zM12 8v4l2.5 2',
  review: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3',
  trade: 'M12 5v14M5 12h14',
  habits: 'M4 6h2M4 12h2M4 18h2M9 6h11M9 12h11M9 18h11',
  flow: 'M3 12c3-6 6 6 9 0s6 6 9 0',
};

/**
 * The day at a glance: Forecast, Moment, Review day and Log trade. A row opens its page; the chevron
 * shows a glimpse inside. Amber = still to do, a tick = done, green = a trade is open.
 */
export function TodayPanel({
  today: now,
  taken,
  missed = [],
  open,
  daily,
  moments,
  forecasts,
  onLogTrade,
  openObjectives,
  publishing,
  flow,
}: {
  today: string;
  taken: StandardTrade[];
  /** Missed trades, for Review day's "Missed trades" step. */
  missed?: StandardTrade[];
  open: StandardTrade[];
  daily?: DailyRepository;
  moments?: { repo: LocalStorageRows<Moment>; open: (m: Moment) => void; create: () => void };
  forecasts?: ForecastAccess;
  onLogTrade?: () => void;
  openObjectives: number;
  publishing: { live: boolean; apiBase: string };
  /** Flow check-ins through the day (the daily review averages them). */
  flow?: { repo: FlowRepository; sync: TradeSync };
}) {
  // ‹ › look at another day (its moments, habits, tags); a new day starts back on today.
  const [offset, setOffset] = useState(0);
  useEffect(() => setOffset(0), [now]);
  const today = offset ? new Date(Date.parse(`${now}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10) : now;
  const dayName = offset === 0 ? 'Today' : offset === -1 ? 'Yesterday' : offset === 1 ? 'Tomorrow' : new Date(`${today}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const [checkins, setCheckins] = useState<FlowEntry[]>([]);
  useEffect(() => void flow?.repo.list().then((l) => setCheckins(l.filter((e) => e.date === today))), [flow?.repo, today]);
  const flowAvg = dailyFlow(checkins).get(today)?.avg ?? null;
  // Stale-while-revalidate: today's last-known forecast shows at once, then Notion's answer replaces it.
  const [forecast, setForecast] = useState<Forecast | null | undefined>(() => cached(today));
  useEffect(() => {
    let live = true;
    forecasts?.store.list(today, today, true).then(
      (l) => {
        if (!live) return;
        setForecast(l[0] ?? null);
        try {
          // Notion's chart links expire, so the cache keeps the pairs only.
          localStorage.setItem(CACHE, JSON.stringify({ date: today, forecast: l[0] ? { ...l[0], day: undefined } : null }));
        } catch {
          /* private mode: no instant forecast next time */
        }
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [forecasts?.store, forecasts?.version, today]);

  const [dayMoments, setMoments] = useState<Moment[]>([]);
  useEffect(() => void moments?.repo.list().then((all) => setMoments(momentsOn(all, today))), [moments?.repo, today]);

  const [review, setReview] = useState<DailyReview | null>(null);
  const [usage, setUsage] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    void daily?.get(today).then((d) => setReview(d ?? emptyDaily(today)));
    void daily?.list().then((all) => {
      const n = new Map<string, number>();
      for (const d of all) for (const g of GROUPS) for (const t of d[g]) n.set(`${g}:${t}`, (n.get(`${g}:${t}`) ?? 0) + 1);
      setUsage(n);
    }, () => setUsage(new Map()));
  }, [daily, today]);

  const [toast, setToast] = useState<{ text: string; undo?: () => void; at?: number } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = (text: string, undo?: () => void) => {
    setToast({ text, undo, at: Date.now() });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  };
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // Optimistic: the tag flips now and saves behind it; a failed save puts it back.
  const saving = useRef(Promise.resolve());
  const setTags = (next: DailyReview, before: DailyReview) => {
    setReview(next);
    saving.current = saving.current.then(() =>
      saveDaily(daily!, next, publishing).catch(() => {
        setReview(before);
        say('Could not save the tag');
      }),
    );
  };
  const toggle = (g: Group, tag: string) => {
    if (!review) return;
    const on = review[g].includes(tag);
    const next = { ...review, [g]: on ? review[g].filter((t) => t !== tag) : [...review[g], tag] };
    setTags(next, review);
    // Undo puts the tag back with a pulse, so you see where it went.
    if (on) say(`Removed ${tag}`, () => (setTags(review, next), requestAnimationFrame(() => void pulse(document.querySelector(`[data-tag="${CSS.escape(`${g}:${tag}`)}"]`)))));
  };

  const list = forecast?.pairs ?? [];
  const rows = dayChecklist(today, {
    taken,
    open,
    moments: dayMoments,
    forecastPairs: forecasts ? (forecast === undefined ? undefined : forecast ? list.length : null) : undefined,
    dailyLogged: !daily || (!!review && hasContent(review)),
    openObjectives,
  });
  const todays = taken.filter((t) => t.trade_date === today);

  const dayTags = review ? GROUPS.flatMap((g) => review[g].map((t) => ({ g, t }))) : [];
  const suggest = GROUPS.flatMap((g) => DAILY_TAGS[g].map((t) => ({ g, t })))
    .filter(({ g, t }) => !review?.[g].includes(t))
    .sort((a, b) => (usage?.get(`${b.g}:${b.t}`) ?? 0) - (usage?.get(`${a.g}:${a.t}`) ?? 0))
    .slice(0, 6);
  // Tags stay in place while you tick them, so the row doesn't jump under your finger or lose an unticked tag.
  const shown = useRef<{ g: Group; t: string }[]>([]);
  const shownDay = useRef(today);
  if (shownDay.current !== today) (shown.current = [], (shownDay.current = today));
  if (review && usage) for (const x of [...dayTags, ...suggest]) if (!shown.current.some((s) => s.g === x.g && s.t === x.t)) shown.current.push(x);

  const [habits, setHabits] = useState(loadHabits);
  // A new day re-reads them, so ticks saved on another device since show too.
  useEffect(() => setHabits(loadHabits()), [now]);
  const setHabitsSaved = (h: Habits) => (setHabits(h), saveHabits(h));
  const habitsToday = habitsOn(habits, today);
  const habitsLeft = habitsToday.filter((x) => !habits.done[today]?.includes(x.id)).length;
  const habitsRow: DayRow = {
    need: habitsLeft > 0,
    done: habitsToday.length > 0 && habitsLeft === 0,
    summary: habitsToday.length ? `${habitsToday.length - habitsLeft} of ${habitsToday.length} done` : 'None yet',
  };
  const [peek, setPeek] = useState<Set<string>>(() => new Set(['forecast']));
  const flip = (k: string) => setPeek((p) => (p.has(k) ? new Set([...p].filter((x) => x !== k)) : new Set([...p, k])));
  const [scrolled, setScrolled] = useState(false);
  // Which rows show, in your order (Customise); hidden rows don't count towards "to do".
  const [order, setOrderState] = useState(loadTodayRows);
  const setOrder = (o: TodayRow[]) => (setOrderState(o), saveTodayRows(o));
  const [customising, setCustomising] = useState(false);
  const left = (['forecast', 'moment', 'review', 'trade'] as const).filter((k) => order.includes(k) && (rows as unknown as Record<string, DayRow>)[k]?.need).length + (order.includes('habits') ? habitsLeft : 0);

  return (
    <section className="panel today-panel" aria-label="Today">
      <header className="today-panel__head">
        <span className="today-panel__day">
          <button type="button" className="icon-btn" aria-label="Day before" onClick={() => setOffset((o) => o - 1)}>
            <Icon name="chevronRight" size={14} className="flip-x" />
          </button>
          <h2 className="today-panel__title">{dayName}</h2>
          <button type="button" className="icon-btn" aria-label="Day after" disabled={offset >= 1} onClick={() => setOffset((o) => o + 1)}>
            <Icon name="chevronRight" size={14} />
          </button>
          {offset !== 0 && (
            <button type="button" className="link small" onClick={() => setOffset(0)}>
              Back to today
            </button>
          )}
        </span>
        <span className={`today-panel__left ${left ? '' : 'is-done'}`}>{left ? `${left} to do` : 'All done'}</span>
        <button type="button" className="link small today-panel__edit" aria-expanded={customising} onClick={() => setCustomising((c) => !c)}>
          {customising ? 'Done' : 'Customise'}
        </button>
      </header>
      {customising && (
        <ul className="today-edit" aria-label="Rows in Today">
          {[...order, ...TODAY_ROWS.filter((k) => !order.includes(k))].map((k) => {
            const on = order.includes(k);
            return (
              <li key={k}>
                <label>
                  <input type="checkbox" checked={on} onChange={() => setOrder(on ? order.filter((x) => x !== k) : [...order, k])} /> {TODAY_ROW_LABEL[k]}
                </label>
                {on && (
                  <span className="today-edit__move">
                    <button type="button" className="icon-btn" aria-label={`Move ${TODAY_ROW_LABEL[k]} up`} disabled={order[0] === k} onClick={() => setOrder(moveRow(order, k, -1))}>
                      ↑
                    </button>
                    <button type="button" className="icon-btn" aria-label={`Move ${TODAY_ROW_LABEL[k]} down`} disabled={order.at(-1) === k} onClick={() => setOrder(moveRow(order, k, 1))}>
                      ↓
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <RowOrder.Provider value={order}>
      <div className="tp-rows">

      {forecasts && (
        <Row k="forecast" label="Forecast" row={rows.forecast} onOpen={() => forecasts.open(today)} peek={peek} flip={flip}>
          {list.length > 0 && (
            <div className={`tp-chips ${scrolled ? 'is-scrolled' : ''}`} tabIndex={0} aria-label="Forecast pairs" onScroll={(e) => setScrolled(e.currentTarget.scrollLeft > 4)}>
              {list.map((p) => (
                <span key={p.pair} className="tp-chip">
                  <b>{p.pair}</b>
                  {p.bias && <span className={p.bias === 'Short' ? 'num--neg' : p.bias === 'Long' ? 'num--pos' : ''}> · {p.bias}</span>}
                  {p.setups.length > 0 && ` · ${p.setups.join(', ')}`}
                </span>
              ))}
            </div>
          )}
        </Row>
      )}

      {moments && (
        <Row k="moment" label="Moment" row={rows.moment} onOpen={moments.create} peek={peek} flip={flip}>
          {dayMoments.map((m) => (
            <button key={m.id} type="button" className="tp-line" onClick={() => moments.open(m)}>
              <time className="num">{momentTime(m) ?? '—'}</time>
              <span>
                <b>{m.type}</b> · {momentLabel(m)}
              </span>
              {needsReflection(m) ? <span className="tp-pill tp-pill--amber">Reflect now</span> : m.emotions[0] && <span className="tp-pill">{m.emotions[0]}</span>}
            </button>
          ))}
        </Row>
      )}

      {flow && (
        <Row
          k="flow"
          label="Flow"
          row={{ need: false, done: checkins.length > 0, summary: checkins.length ? `${checkins.length} check-in${checkins.length === 1 ? '' : 's'} · avg ${flowAvg}/10` : 'How in-flow are you right now?' }}
          onOpen={() => flip('flow')}
          peek={peek}
          flip={flip}
        >
          <FlowCheckIn date={today} repo={flow.repo} publishing={{ ...publishing, sync: flow.sync }} onAdded={(e) => setCheckins((c) => [...c, e])} />
        </Row>
      )}

      {daily && (
        <Row k="review" label="Review day" row={rows.review} href={`#/review/day/${today}`} peek={peek} flip={flip}>
          <ol className="tp-steps" aria-label="Review day steps">
            {reviewDaySteps(today, { taken, missed, moments: dayMoments, review }).map((st) => (
              <li key={st.title} className={st.done ? 'is-done' : 'is-todo'}>
                <a href={`#/review/day/${today}`}>
                  <span className="tp-steps__title">{st.title}</span>
                  <span className="tp-steps__sub">{st.summary}</span>
                </a>
              </li>
            ))}
          </ol>
          {(rows.toAssess > 0 || openObjectives > 0) && (
            <div className="tp-links">
              {rows.toAssess > 0 && <a href={journalLink({ review: 'pending', from: rows.assessFrom })}>{rows.toAssess} {rows.toAssess === 1 ? 'trade' : 'trades'} to assess</a>}
              {openObjectives > 0 && <a href="#/review/week">{openObjectives} {openObjectives === 1 ? 'objective' : 'objectives'} this week</a>}
            </div>
          )}
          <div className="tp-tags" role="group" aria-label="Tags for today">
            {shown.current.map(({ g, t }) => {
              const on = !!review?.[g].includes(t);
              return (
                <button key={`${g}:${t}`} data-tag={`${g}:${t}`} type="button" className={`tp-tag ${on ? 'is-on' : ''}`} aria-pressed={on} onClick={() => toggle(g, t)}>
                  {t}
                </button>
              );
            })}
            <a className="tp-tag tp-tag--all" href={`#/review/day/${today}`}>
              All tags
            </a>
          </div>
        </Row>
      )}

      <Row k="trade" label="Log trade" row={rows.trade} onOpen={onLogTrade} href={onLogTrade ? undefined : '#/journal'} peek={peek} flip={flip}>
        {[...open, ...todays].map((t) => (
          <a key={t.id} className="tp-line" href={journalLink({ from: t.trade_date, to: t.trade_date })}>
            <time className="num">{t.trade_date === today ? 'Today' : t.trade_date.slice(5)}</time>
            <span>
              <b>{t.currency_pair}</b>
              {typeof t.optional.direction === 'string' && ` ${t.optional.direction}`} · {t.setup}
            </span>
            {open.includes(t) ? <span className="tp-pill tp-pill--live">Open</span> : <span className={`tp-pill num ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</span>}
          </a>
        ))}
      </Row>

      <Row k="habits" label="Habits" row={habitsRow} onOpen={() => flip('habits')} peek={peek} flip={flip}>
        <HabitsList today={today} habits={habits} onChange={setHabitsSaved} />
      </Row>

      </div>
      </RowOrder.Provider>

      {createPortal(
      <div className={`toast ${toast ? 'is-on' : ''}`} role="status">
        <span>{toast?.text}</span>
        {/* Runs down while Undo still works; restarts with each new toast. */}
        {toast?.undo && <span key={toast.at} className="toast__timer" aria-hidden="true" />}
        {toast?.undo && (
          <button
            type="button"
            onClick={() => {
              toast.undo!();
              setToast(null);
            }}
          >
            Undo
          </button>
        )}
      </div>,
        document.body,
      )}
    </section>
  );
}

const RowOrder = createContext<TodayRow[]>([...TODAY_ROWS]);

function Row({
  k,
  label,
  row,
  onOpen,
  href,
  peek,
  flip,
  children,
}: {
  k: keyof typeof ICONS;
  label: string;
  row: DayRow;
  onOpen?: () => void;
  href?: string;
  peek: Set<string>;
  flip: (k: string) => void;
  children: ReactNode;
}) {
  const inside = (Array.isArray(children) ? children : [children]).flat().some(Boolean);
  const isOpen = inside && peek.has(k);
  const order = useContext(RowOrder);
  if (!order.includes(k as TodayRow)) return null;
  const body = (
    <>
      <span className="tp-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d={ICONS[k]} />
        </svg>
      </span>
      <span className="tp-text">
        <span className="tp-label">{label}</span>
        <span className="tp-sum">{row.summary || ' '}</span>
      </span>
    </>
  );
  return (
    <div className={`tp-row ${isOpen ? 'is-open' : ''}`} style={{ order: order.indexOf(k as TodayRow) }}>
      <div className="tp-head">
        {href ? (
          <a className="tp-open" href={href}>
            {body}
          </a>
        ) : (
          <button type="button" className="tp-open" onClick={onOpen}>
            {body}
          </button>
        )}
        <span className="tp-mark" role="img" aria-label={row.need ? 'Needs doing' : row.live ? 'Trade open' : row.done ? 'Done' : 'Nothing yet'}>
          <span className={`tp-dot ${row.need ? '' : 'is-out'}`} />
          {row.live ? (
            <span className="tp-dot tp-dot--live" />
          ) : (
            <svg className={`tp-tick ${row.done ? '' : 'is-out'}`} viewBox="0 0 24 24">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          )}
        </span>
        {inside ? (
          <button type="button" className="tp-more" aria-expanded={isOpen} aria-label={`Glimpse inside ${label}`} onClick={() => flip(k)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
        ) : (
          <span className="tp-more" aria-hidden="true" />
        )}
      </div>
      <div className="tp-peek" inert={!isOpen}>
        <div>
          <div className="tp-peek__in">{children}</div>
        </div>
      </div>
    </div>
  );
}
