import { isTaken } from './status';
import type { StandardTrade } from './types';

/** Charts of what price did after a trade: at the close, 3 days on and a week on. */
export const FOLLOW_UPS = [
  { key: 'close', days: 0, label: 'After close' },
  { key: '3d', days: 3, label: '3 days later' },
  { key: '1w', days: 7, label: '1 week later' },
] as const;
export type FollowUpKey = (typeof FOLLOW_UPS)[number]['key'];
/** Answered (chart added) or skipped, by `${tradeId}:${stage}`; a bare trade id is the older after-close ask. */
export type FollowUpMarks = Record<string, string>;

const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const closedOn = (t: StandardTrade) => (typeof t.optional.date_closed === 'string' && t.optional.date_closed ? t.optional.date_closed.slice(0, 10) : t.trade_date);

/**
 * Charts due today: each closed trade's stage once its day has come, until a chart is added or it's skipped.
 * Only trades closed in the last `window` days ask, so old trades don't flood the list.
 */
export function followUpsDue(trades: StandardTrade[], today: string, marks: FollowUpMarks, window = 21) {
  const from = plusDays(today, -window);
  return trades
    .filter((t) => isTaken(t) && closedOn(t) >= from && closedOn(t) <= today)
    .flatMap((t) =>
      FOLLOW_UPS.filter((s) => plusDays(closedOn(t), s.days) <= today)
        .slice(-1) // only the latest stage due: one missed gives way to the next, so asks don't stack up
        .filter((s) => !marks[`${t.id}:${s.key}`] && !(s.key === 'close' && marks[t.id]))
        .map((s) => ({ trade: t, stage: s })),
    )
    .sort((a, b) => closedOn(a.trade).localeCompare(closedOn(b.trade)));
}
