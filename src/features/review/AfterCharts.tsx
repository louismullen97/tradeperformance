import { useEffect, useState } from 'react';
import { plainError } from '../../domain/plainError';
import { isTaken } from '../../domain/trades/status';
import { mirrored } from '../../domain/sync/mirror';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import { uploadImage } from '../../sources/http/db';
import { sendTradeEdit } from '../../sources/http/reviewPublisher';
import { forgetImages } from '../journal/TradeImages';
import { toShot } from '../moments/MomentDialog';
import { fmtR, Icon, Spinner } from '../../ui/primitives';

const KEY = 'tradelens.after.v1';
type Mark = 'done' | 'skipped' | 'weekly';
export const readAfter = (): Record<string, string> => read();
const read = (): Record<string, Mark> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
};
export const markAfter = (ids: string[], m: 'done' | 'skipped') => mark(ids, m);
const mark = (ids: string[], m: Mark) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), ...Object.fromEntries(ids.map((id) => [id, m])) }));
    mirrored(KEY, localStorage);
  } catch {
    /* storage unavailable */
  }
};

/** Puts a chart on the trade: into its Notion page (with a caption), or its Taurus screenshots. */
export async function addAfterChart(t: StandardTrade, file: File, caption: string, live: boolean, onEdit: (t: StandardTrade, changes: Record<string, TradeFieldValue>) => void) {
  const { preview: _p, ...shot } = await toShot(file, 'after');
  if (live && t.source.kind === 'notion') {
    await sendTradeEdit('/api/notion', { dataSourceId: t.source.datasetId, pageId: t.source.recordId, values: {}, images: [{ ...shot, caption }] });
    forgetImages(t.id);
  } else {
    const have = Array.isArray(t.optional.screenshots) ? (t.optional.screenshots as string[]) : [];
    onEdit(t, { screenshots: [...have, await uploadImage(shot)] });
  }
}

/** Trades still waiting for an after chart: closed (taken) trades dated `from`..`to` that weren't answered or skipped. */
export const awaitingAfter = (trades: StandardTrade[], from: string, to: string, weekly = false) => {
  const m = read();
  // That week's review keeps what it asked until answered or skipped; daily reviews stop asking once the week has.
  return trades.filter((t) => isTaken(t) && t.trade_date >= from && t.trade_date <= to && (!m[t.id] || (weekly && m[t.id] === 'weekly')));
};

/**
 * "How did price behave after?": one chart per recent trade, added to the trade itself, or skipped with one tap.
 * `weekly` is the last ask: whatever is shown there isn't asked about again.
 */
export function AfterCharts({ trades, live, onEdit, weekly }: { trades: StandardTrade[]; live: boolean; onEdit: (t: StandardTrade, changes: Record<string, TradeFieldValue>) => void; weekly?: boolean }) {
  const [list] = useState(trades);
  const [left, setLeft] = useState(() => trades.map((t) => t.id));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (weekly) mark(list.map((t) => t.id), 'weekly');
  }, [weekly, list]);
  // shortcut: a later week's review never asks about an earlier week's trades; widen the range if old ones should come back.
  const done = (t: StandardTrade, m: Mark) => (mark([t.id], m), setLeft((l) => l.filter((id) => id !== t.id)));
  const add = async (t: StandardTrade, file: File | undefined) => {
    if (!file?.type.startsWith('image/')) return;
    setBusy(t.id);
    setError(null);
    try {
      await addAfterChart(t, file, 'After', live, onEdit);
      done(t, 'done');
    } catch (e) {
      setError(plainError(e, "Couldn't add that chart."));
    } finally {
      setBusy(null);
    }
  };
  const shown = list.filter((t) => left.includes(t.id));
  if (!shown.length) return null;
  return (
    <section className="panel after-charts">
      <header className="panel__head">
        <div>
          <h2 className="section-title">How did price behave after?</h2>
          <p className="section-sub">{weekly ? 'Last chance this week: add a chart of what price did after each trade.' : 'Add a chart of what price did after you closed. It goes on the trade.'}</p>
        </div>
      </header>
      <ul className="list">
        {shown.map((t) => (
          <li key={t.id} className="list__item">
            <span className="list__main">
              <span className="strong">{t.currency_pair}</span> <span className="muted">· {t.setup} · {t.trade_date.slice(5)}</span>
            </span>
            <span className="num">{fmtR(t.result_r)}</span>
            <label className="btn btn--sm">
              {busy === t.id ? <Spinner /> : <Icon name="image" size={14} />} Add a chart
              <input type="file" accept="image/*" hidden disabled={busy === t.id} onChange={(e) => (void add(t, e.target.files?.[0]), (e.target.value = ''))} />
            </label>
            <button className="btn btn--sm btn--ghost" onClick={() => done(t, 'skipped')}>
              Skip
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="small num-loss" role="alert">{error}</p>}
    </section>
  );
}
