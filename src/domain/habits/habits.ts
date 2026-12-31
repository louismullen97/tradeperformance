import { mirrored } from '../sync/mirror';
/**
 * Your own daily habits on the Dashboard ("Gym", "Webinar"): ticked off each day, and counted in
 * the Review's Discipline from the day each was added until the day it was removed.
 * Kept in this browser and copied to Tradelens' database, so they follow you across devices.
 */
export interface Habit {
  id: string;
  title: string;
  /** First day it counts (the day it was added). */
  since: string;
  /** Removed: it stops counting from this day; earlier days keep their ticks. */
  until?: string;
}

export interface Habits {
  items: Habit[];
  /** Ticked habit ids by date. */
  done: Record<string, string[]>;
}

const KEY = 'tradelens.habits.v1';

export function loadHabits(storage: Storage = localStorage): Habits {
  try {
    const v = JSON.parse(storage.getItem(KEY) ?? 'null') as Habits | null;
    return v && Array.isArray(v.items) && v.done && typeof v.done === 'object' ? v : { items: [], done: {} };
  } catch {
    return { items: [], done: {} };
  }
}

export function saveHabits(h: Habits, storage: Storage = localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(h));
    mirrored(KEY, storage);
  } catch {
    /* storage full or blocked: today's ticks still show until reload */
  }
}

/** The habits that count on a day. */
export const habitsOn = (h: Habits, date: string) => h.items.filter((x) => x.since <= date && (!x.until || date < x.until));

const nextDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** `daily` false: a goal for today only, gone from the list tomorrow (its tick still counts for today). */
export function addHabit(h: Habits, title: string, today: string, daily = true): Habits {
  const t = title.trim().slice(0, 60);
  if (!t || habitsOn(h, today).some((x) => x.title.toLowerCase() === t.toLowerCase())) return h;
  return { ...h, items: [...h.items, { id: crypto.randomUUID(), title: t, since: today, ...(daily ? {} : { until: nextDay(today) }) }] };
}

/** Every day, or today only (leaves the list tomorrow). */
export function setDaily(h: Habits, id: string, today: string, daily: boolean): Habits {
  return { ...h, items: h.items.map((x) => (x.id !== id ? x : daily ? { id: x.id, title: x.title, since: x.since } : { ...x, until: nextDay(today) })) };
}

/** Removed today: it no longer counts from today, and a habit added today disappears entirely. */
export function removeHabit(h: Habits, id: string, today: string): Habits {
  const items = h.items.flatMap((x) => (x.id !== id ? [x] : x.since >= today ? [] : [{ ...x, until: today }]));
  return { items, done: { ...h.done, [today]: (h.done[today] ?? []).filter((d) => d !== id) } };
}

export function toggleHabit(h: Habits, id: string, date: string): Habits {
  const day = h.done[date] ?? [];
  return { ...h, done: { ...h.done, [date]: day.includes(id) ? day.filter((d) => d !== id) : [...day, id] } };
}

/** Ticks out of habits due, over the given days. */
export function habitScore(h: Habits, dates: string[]): { done: number; due: number } {
  let done = 0;
  let due = 0;
  for (const d of dates) {
    const on = habitsOn(h, d);
    due += on.length;
    done += on.filter((x) => h.done[d]?.includes(x.id)).length;
  }
  return { done, due };
}
