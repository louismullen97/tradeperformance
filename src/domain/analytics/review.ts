export type ReviewPeriod = 'week' | 'month' | 'quarter';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T00:00:00Z`);
const dayFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthFmt = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export interface PeriodRange {
  start: string;
  end: string;
  label: string;
}

/** The week (Mon–Sun), calendar month or calendar quarter containing `anchor`. */
export function periodRange(period: ReviewPeriod, anchor: string): PeriodRange {
  const d = utc(anchor);
  if (period === 'week') {
    const start = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000);
    const end = new Date(start.getTime() + 6 * 86_400_000);
    return { start: iso(start), end: iso(end), label: `${dayFmt.format(start)} – ${dayFmt.format(end)} ${end.getUTCFullYear()}` };
  }
  if (period === 'month') {
    const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
    const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
    return { start: iso(start), end: iso(end), label: monthFmt.format(start) };
  }
  const q = Math.floor(d.getUTCMonth() / 3);
  const start = new Date(Date.UTC(d.getUTCFullYear(), q * 3, 1));
  const end = new Date(Date.UTC(d.getUTCFullYear(), q * 3 + 3, 0));
  return { start: iso(start), end: iso(end), label: `Q${q + 1} ${d.getUTCFullYear()}` };
}

/** Move the anchor by whole periods. */
export function shiftPeriod(period: ReviewPeriod, anchor: string, delta: number): string {
  const d = utc(periodRange(period, anchor).start);
  if (period === 'week') return iso(new Date(d.getTime() + delta * 7 * 86_400_000));
  const months = period === 'month' ? delta : delta * 3;
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1)));
}

export const PERIOD_NOUN: Record<ReviewPeriod, string> = { week: 'week', month: 'month', quarter: 'quarter' };

/**
 * The prior period cut to the same number of days as the current one so far, so an unfinished
 * month is compared with the first days of the last one, not all of it. `days` is null when the
 * current period is over (the whole prior period is used).
 */
export function likeForLike(range: PeriodRange, prev: PeriodRange, today: string): PeriodRange & { days: number | null } {
  if (today < range.start || today >= range.end) return { ...prev, days: null };
  const days = Math.round((utc(today).getTime() - utc(range.start).getTime()) / 86_400_000) + 1;
  const end = iso(new Date(utc(prev.start).getTime() + (days - 1) * 86_400_000));
  return { ...prev, end: end < prev.end ? end : prev.end, days };
}

export interface PastPeriod extends PeriodRange {
  trades: number;
  netR: number;
}

/** Every week, month or quarter of `today`'s year so far, newest first, with its taken trades and net R. Computed from trades, so nothing extra is stored. */
export function pastPeriods(period: ReviewPeriod, today: string, taken: { trade_date: string; result_r: number | null }[]): PastPeriod[] {
  const out: PastPeriod[] = [];
  const first = periodRange(period, `${today.slice(0, 4)}-01-01`).start;
  for (let a = today; ; a = shiftPeriod(period, a, -1)) {
    const r = periodRange(period, a);
    const ts = taken.filter((t) => t.trade_date >= r.start && t.trade_date <= r.end);
    out.push({ ...r, trades: ts.length, netR: ts.reduce((s, t) => s + (t.result_r ?? 0), 0) });
    if (r.start <= first) return out;
  }
}
