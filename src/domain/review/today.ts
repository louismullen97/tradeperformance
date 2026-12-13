import { periodRange, shiftPeriod } from '../analytics/review';
import type { Moment } from '../moments/moments';
import type { StandardTrade } from '../trades/types';
import { ASR_STEPS, type DailyReview } from './daily';
import { reviewState } from './tradeReview';

/** A Watching or Avoided Moment nobody has come back to yet. */
export const needsReflection = (m: Moment) => (m.type === 'Avoided' || m.type === 'Watching') && !m.outcome && !m.actingOnIt && !m.profitableResponse;

export interface DayRow {
  /** Amber: something here still needs doing today. */
  need: boolean;
  /** Tick: done for today. */
  done: boolean;
  summary: string;
  /** Green: a trade is open right now. */
  live?: boolean;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * The Dashboard's Today panel: Forecast, Moment, Review day and Log trade, each with a short summary
 * and whether it needs doing. `taken` are taken trades; weekends ask for no forecast or review.
 * `forecastPairs` is null when today has no forecast, undefined while that's not known yet.
 */
export function dayChecklist(
  today: string,
  opts: { taken: StandardTrade[]; open: StandardTrade[]; moments: Moment[]; forecastPairs: number | null | undefined; dailyLogged: boolean; openObjectives: number },
) {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() % 6 !== 0;
  const from = periodRange('week', shiftPeriod('week', today, -1)).start;
  const toAssess = opts.taken.filter((t) => t.trade_date >= from && t.trade_date <= today && reviewState(t) === 'pending').length;
  const reflect = opts.moments.filter(needsReflection).length;
  const loggedToday = opts.taken.filter((t) => t.trade_date === today).length;

  const forecast: DayRow =
    opts.forecastPairs === undefined
      ? { need: false, done: false, summary: '' }
      : opts.forecastPairs === null
        ? { need: weekday, done: false, summary: 'Not written yet' }
        : { need: false, done: true, summary: plural(opts.forecastPairs, 'pair') };
  const moment: DayRow = { need: reflect > 0, done: opts.moments.length > 0 && !reflect, summary: opts.moments.length ? [`${opts.moments.length} today`, reflect && `${reflect} to reflect on`].filter(Boolean).join(' · ') : 'None yet' };
  const review: DayRow = {
    need: (weekday && !opts.dailyLogged) || toAssess > 0,
    done: opts.dailyLogged && !toAssess,
    summary: [opts.dailyLogged ? 'Reviewed' : 'Not reviewed yet', toAssess && `${toAssess} to assess`].filter(Boolean).join(' · '),
  };
  const trade: DayRow = opts.open.length
    ? { need: false, done: false, live: true, summary: `${opts.open.length} open` }
    : { need: false, done: loggedToday > 0, summary: loggedToday ? `${loggedToday} today` : 'None today' };
  const rows = { forecast, moment, review, trade };
  return { ...rows, left: Object.values(rows).filter((r) => r.need).length, toAssess, assessFrom: from };
}

/** Review day's parts in order, for the Today panel: what's done and what still needs doing (amber). */
export function reviewDaySteps(today: string, opts: { taken: StandardTrade[]; missed: StandardTrade[]; moments: Moment[]; review: DailyReview | null }) {
  const traded = opts.taken.filter((t) => t.trade_date === today);
  const missed = opts.missed.filter((t) => t.trade_date === today);
  const toAssess = traded.filter((t) => reviewState(t) === 'pending').length;
  const noReason = missed.filter((t) => !t.optional.missed_reason).length;
  const reflect = opts.moments.filter(needsReflection).length;
  return [
    { title: 'Trades taken', done: !toAssess, summary: traded.length ? (toAssess ? `${toAssess} of ${traded.length} to assess` : `${plural(traded.length, 'trade')} assessed`) : 'None today' },
    { title: 'Missed trades', done: !noReason, summary: missed.length ? (noReason ? `${noReason} without a reason` : plural(missed.length, 'missed trade')) : 'None today' },
    { title: 'Moments', done: !reflect, summary: opts.moments.length ? (reflect ? `${reflect} to reflect on` : plural(opts.moments.length, 'Moment')) : 'None today' },
    ...ASR_STEPS.map((st) => ({ title: st.title, done: !!opts.review && st.done(opts.review), summary: opts.review && st.done(opts.review) ? 'Done' : 'Not yet' })),
  ];
}
