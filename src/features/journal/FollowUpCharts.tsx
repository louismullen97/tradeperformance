import { useState } from 'react';
import { followUpsDue, type FollowUpKey } from '../../domain/trades/followUps';
import { plainError } from '../../domain/plainError';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import { fmtR, Icon, Spinner } from '../../ui/primitives';
import { addAfterChart, markAfter, readAfter } from '../review/AfterCharts';

/**
 * "Charts due": what price did after each trade, at the close, 3 days on and a week on. Each one sits here,
 * like trades to review, until a chart is added or it's skipped; the chart goes on the trade with its caption.
 */
export function FollowUpCharts({ trades, live, onEdit, onOpen }: { trades: StandardTrade[]; live: boolean; onEdit: (t: StandardTrade, changes: Record<string, TradeFieldValue>) => void; onOpen: (t: StandardTrade) => void }) {
  const [marks, setMarks] = useState(readAfter);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const due = followUpsDue(trades, new Date().toLocaleDateString('en-CA'), marks);
  if (!due.length) return null;
  // The after-close one also answers the daily review's "How did price behave after?" ask.
  const done = (t: StandardTrade, stage: FollowUpKey, m: 'done' | 'skipped') => (markAfter(stage === 'close' ? [`${t.id}:${stage}`, t.id] : [`${t.id}:${stage}`], m), setMarks(readAfter()));
  const add = async (t: StandardTrade, stage: FollowUpKey, label: string, file: File | undefined) => {
    if (!file?.type.startsWith('image/')) return;
    const k = `${t.id}:${stage}`;
    setBusy(k);
    setError(null);
    try {
      await addAfterChart(t, file, label, live, onEdit);
      done(t, stage, 'done');
    } catch (e) {
      setError(plainError(e, "Couldn't add that chart."));
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="panel follow-ups">
      <header className="follow-ups__head">
        <strong>
          {due.length} post-trade chart{due.length === 1 ? '' : 's'} due
        </strong>
        <span className="small muted">What price did after: at the close, 3 days on and a week on.</span>
      </header>
      <ul className="follow-ups__list">
        {due.map(({ trade: t, stage }) => {
          const k = `${t.id}:${stage.key}`;
          return (
            <li key={k}>
              <button type="button" className="follow-ups__trade" onClick={() => onOpen(t)}>
                <b>{t.currency_pair}</b> <span className="muted">· {t.setup} · {t.trade_date.slice(5)}</span>
              </button>
              <span className="badge">{stage.label}</span>
              <span className={`num ${t.result_r > 0 ? 'num-gain' : t.result_r < 0 ? 'num-loss' : ''}`}>{fmtR(t.result_r)}</span>
              <label className="btn btn--sm">
                {busy === k ? <Spinner /> : <Icon name="image" size={14} />} Add chart
                <input type="file" accept="image/*" hidden disabled={busy === k} onChange={(e) => (void add(t, stage.key, stage.label, e.target.files?.[0]), (e.target.value = ''))} />
              </label>
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => done(t, stage.key, 'skipped')}>
                Skip
              </button>
            </li>
          );
        })}
      </ul>
      {error && (
        <p className="small num-loss" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
