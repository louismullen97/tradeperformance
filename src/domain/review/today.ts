import { periodRange, shiftPeriod } from '../analytics/review';
import { journalLink } from '../journal/journalQuery';
import type { StandardTrade } from '../trades/types';
import { reviewState } from './tradeReview';

export interface TodayTask {
  key: string;
  label: string;
  href: string;
}

/**
 * What needs doing now, for the Dashboard: trades from this or last week still
 * waiting for their assessment, today's Daily review, and this week's open objectives.
 * `trades` are taken trades; weekends don't ask for a Daily review.
 */
export function todayTasks(trades: StandardTrade[], today: string, opts: { dailyLogged: boolean; openObjectives: number; openTrades?: number; forecastDue?: boolean }): TodayTask[] {
  const from = periodRange('week', shiftPeriod('week', today, -1)).start;
  const pending = trades.filter((t) => t.trade_date >= from && t.trade_date <= today && reviewState(t) === 'pending').length;
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() % 6 !== 0;
  const tasks: TodayTask[] = [];
  if (opts.openTrades) tasks.push({ key: 'open', label: `${opts.openTrades} open trade${opts.openTrades === 1 ? '' : 's'} to close`, href: '#/journal' });
  if (pending) tasks.push({ key: 'assess', label: `${pending} trade${pending === 1 ? '' : 's'} to assess`, href: journalLink({ review: 'pending', from }) });
  if (weekday && opts.forecastDue) tasks.push({ key: 'forecast', label: "Today's forecast not written", href: '#/overview' });
  if (weekday && !opts.dailyLogged) tasks.push({ key: 'daily', label: 'Daily review not logged today', href: '#/review/day' });
  if (opts.openObjectives) tasks.push({ key: 'objectives', label: `${opts.openObjectives} objective${opts.openObjectives === 1 ? '' : 's'} this week`, href: '#/review/week' });
  return tasks;
}
