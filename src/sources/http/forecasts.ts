import type { Bias, Forecast, ForecastPair } from '../../domain/forecast/forecast';
import { centreTarget } from '../../domain/centre/settings';
import type { DataSourceConnector } from '../../domain/source/types';
import type { UpdateTradeRequest } from '../../domain/trades/writeback';

export type SectionTarget = { day: true } | { index: number; pair: string } | { update: number };
type Note = { notes: string; images: NonNullable<UpdateTradeRequest['images']> };
export type NewPair = Omit<ForecastPair, 'charts' | 'images'> & { images: NonNullable<UpdateTradeRequest['images']> };
export interface ForecastStore {
  /** Forecasts dated from..to (YYYY-MM-DD); `pairs` also reads each page's pairs. */
  list(from: string, to: string, pairs?: boolean): Promise<Forecast[]>;
  /** Adds pairs, and notes for the whole day, to the day's forecast (never rewrites what's there). */
  save(date: string, pairs: NewPair[], day?: Note, update?: Note & { time: string }): Promise<{ url?: string }>;
  /** Deletes the `index`th saved pair of the day, checked against its name so a changed page isn't cut wrongly. */
  removePair(date: string, index: number, pair: string): Promise<void>;
  /** Rewrites a saved pair (bias, setups, plan) or the day's notes in place; new charts are added, saved ones kept. */
  update(date: string, target: SectionTarget, change: { bias?: Bias | null; setups?: string[]; text: string; images: NewPair['images'] }): Promise<void>;
  /** Publishes (or unpublishes) the day's forecast; returns its link path while published. Notion only. */
  share?(date: string, on: boolean): Promise<{ path?: string }>;
  /** The day as last read with its pairs (null = no forecast that day), or undefined if not read yet. */
  cached?(date: string): Forecast | null | undefined;
}

async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? { headers: { Accept: 'application/json' } } : { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error((json as { error?: { message?: string } } | null)?.error?.message ?? `Notion request failed (HTTP ${res.status}).`);
  return json as T;
}

/** Forecasts in the Notion database whose name has "Forecast" in it, else a calendar (Forecast pages in a Master Calendar); one is created beside the journal on first save if there's none. */
export function notionForecasts(base: string, connector: DataSourceConnector): ForecastStore {
  let found: Promise<string | undefined> | undefined;
  // The last read of each day, so a day opens at once while it's read again.
  const seen = new Map<string, Forecast | null>();
  const find = () => (found ??= connector.listDatasets().then((l) => (l.find((d) => /forecast/i.test(d.name)) ?? l.find((d) => /calendar/i.test(d.name)))?.id).catch((e) => ((found = undefined), Promise.reject(e))));
  return {
    async list(from, to, pairs) {
      const id = await find();
      const l = id ? await call<Forecast[]>(`${base}/forecasts?dataSourceId=${id}&from=${from}&to=${to}${pairs ? '&pairs=1' : ''}`) : [];
      if (pairs) {
        // Every day read: a day with no forecast is known to be empty too.
        for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) seen.set(d.toISOString().slice(0, 10), null);
        for (const f of l) seen.set(f.date, f);
      }
      return l;
    },
    cached: (date) => seen.get(date),
    async save(date, pairs, day, update) {
      seen.delete(date);
      let id = await find();
      if (!id) {
        const near = centreTarget('trades') ?? (await connector.listDatasets())[0]?.id;
        if (!near) throw new Error('Connect your Trading Centre first.');
        id = (await call<{ dataSourceId: string }>(`${base}/forecast-database`, { nearDataSourceId: near })).dataSourceId;
        found = Promise.resolve(id);
      }
      return call<{ url: string }>(`${base}/forecasts`, { dataSourceId: id, date, pairs, ...(day && { day }), ...(update && { update }) });
    },
    async removePair(date, index, pair) {
      seen.delete(date);
      const id = await find();
      if (id) await call(`${base}/forecast-pair/remove`, { dataSourceId: id, date, index, pair });
    },
    async update(date, target, change) {
      seen.delete(date);
      const id = await find();
      if (id) await call(`${base}/forecast-section`, { dataSourceId: id, date, target, ...change });
    },
    async share(date, on) {
      const id = await find();
      if (!id) throw new Error('Save the forecast first, then publish it.');
      return call<{ path?: string }>('/api/forecast-share', { dataSourceId: id, date, on });
    },
  };
}

/** Demo mode: forecasts kept in this browser, charts included while there's room. */
export function localForecasts(key = 'tradelens.forecasts.v1'): ForecastStore {
  const read = (): Forecast[] => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '[]');
    } catch {
      return [];
    }
  };
  return {
    async list(from, to) {
      return read().filter((f) => f.date >= from && f.date <= to);
    },
    async save(date, pairs, note, update) {
      const all = read();
      const day = all.find((f) => f.date === date) ?? (all.push({ id: `local-${date}`, date, pairs: [] }), all.at(-1)!);
      const pics = (images: NewPair['images']) => images.map((i) => ({ url: `data:${i.contentType};base64,${i.base64}`, ...(i.caption && { name: i.caption }) }));
      day.pairs!.push(...pairs.map(({ images, ...p }) => ({ ...p, charts: images.length, images: pics(images) })));
      if (update) day.updates = [...(day.updates ?? []), { time: update.time, notes: update.notes, charts: update.images.length, images: pics(update.images) }];
      if (note) day.day = { notes: [day.day?.notes, note.notes].filter(Boolean).join('\n'), charts: (day.day?.charts ?? 0) + note.images.length, images: [...(day.day?.images ?? []), ...pics(note.images)] };
      try {
        localStorage.setItem(key, JSON.stringify(all));
      } catch {
        // Browser storage is full (a few MB): keep every forecast, its charts as counts only.
        for (const f of all) {
          f.pairs?.forEach((p) => delete p.images);
          if (f.day) delete f.day.images;
        }
        try {
          localStorage.setItem(key, JSON.stringify(all));
        } catch {
          throw new Error("Couldn't save the forecast in this browser.");
        }
      }
      return {};
    },
    async update(date, target, { images, text, ...rest }) {
      const all = read();
      const f = all.find((x) => x.date === date);
      const pics = images.map((i) => ({ url: `data:${i.contentType};base64,${i.base64}` }));
      if (f && 'day' in target && f.day) f.day = { ...f.day, notes: text, charts: f.day.charts + pics.length, images: [...(f.day.images ?? []), ...pics] };
      const u = f && 'update' in target ? f.updates?.[target.update] : undefined;
      if (u) Object.assign(u, { notes: text, charts: u.charts + pics.length, images: [...(u.images ?? []), ...pics] });
      const p = f && 'index' in target ? f.pairs?.[target.index] : undefined;
      if (p) Object.assign(p, rest, { plan: text, charts: (p.charts ?? 0) + pics.length, images: [...(p.images ?? []), ...pics] });
      localStorage.setItem(key, JSON.stringify(all));
    },
    async removePair(date, index) {
      const all = read();
      all.find((f) => f.date === date)?.pairs?.splice(index, 1);
      localStorage.setItem(key, JSON.stringify(all));
    },
  };
}
