import { useMemo, useRef, useState } from 'react';
import { FILTER_SEP } from '../../domain/analytics/analytics';
import { getDimension } from '../../domain/analytics/dimensions';
import { journalLink, TAG_SEP, type JournalQuery } from '../../domain/journal/journalQuery';
import { plainError } from '../../domain/plainError';
import { DEFAULT_GOAL, filterString, TEST_VERDICTS, testQuery, testResults, type StrategyTest, type TestVerdict } from '../../domain/tests/tests';
import type { TradeSummary } from '../../domain/trades/summary';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import { EquityCurve } from '../../ui/charts/EquityCurve';
import { pulse } from '../../ui/motion';
import { PageWindow } from '../../ui/PageWindow';
import { fmtDate, fmtR, Icon, signTone, Spinner } from '../../ui/primitives';
import { TradeFilters } from '../journal/TradeFilters';
import { setAnalyseMode } from '../performance/PerformanceTabs';
import { deleteCentreRow, saveCentreRow, saveLesson, type LessonServices } from './saveLesson';

type TestDraft = Omit<StrategyTest, 'id' | 'source'>;
const COLUMNS: [string, string, 'select' | 'rich_text' | 'number'][] = [['filter', 'Filter', 'rich_text'], ['goal', 'Goal', 'number'], ['target', 'Target R', 'number'], ['verdict', 'Verdict', 'select'], ['notes', 'Notes', 'rich_text']];

/** "3 Touch · London · from 1 Nov": the filter in words. */
export function describeFilter(q: JournalQuery): string {
  const parts = Object.values(q.dims).map((v) => v.split(FILTER_SEP).join(' or '));
  if (q.tag) parts.push(...q.tag.split(FILTER_SEP).map((x) => x.split(TAG_SEP)[1] ?? x));
  if (q.from) parts.push(`from ${fmtDate(q.from)}`);
  if (q.to) parts.push(`to ${fmtDate(q.to)}`);
  return parts.join(' · ') || 'Every setup';
}

/** Single choices in the filter, ready to prefill a backtest in Quick log. */
const prefillOf = (q: JournalQuery): Record<string, TradeFieldValue> => ({
  trade_status: 'backtest',
  ...Object.fromEntries(Object.entries(q.dims).filter(([k, v]) => !v.includes(FILTER_SEP) && k !== 'weekday' && getDimension(k))),
});

const ratio = (n: number | null) => (n === null ? '—' : `${Math.round(n * 100)}%`);
const num = (n: number | null) => (n === null ? '—' : n.toFixed(2));

export function Ring({ value, label }: { value: number; label: string }) {
  const c = 2 * Math.PI * 16;
  return (
    <span className="test-ring" role="img" aria-label={label}>
      <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden>
        <circle cx="20" cy="20" r="16" className="test-ring__track" />
        {value > 0 && <circle cx="20" cy="20" r="16" className="test-ring__fill" strokeDasharray={`${c * value} ${c}`} transform="rotate(-90 20 20)" />}
      </svg>
    </span>
  );
}

/** New or edit: the question (a journal filter), how many backtests, and what would make it worth adopting. */
function TestWindow({ test, trades, live, onClose, onSave, onDelete }: {
  test: StrategyTest | null;
  trades: StandardTrade[];
  live: boolean;
  onClose: () => void;
  onSave: (d: TestDraft) => Promise<void>;
  onDelete?: () => Promise<void>;
}) {
  const [d, setD] = useState<TestDraft>(test ?? { title: '', filter: '', goal: DEFAULT_GOAL, target: null, verdict: null, notes: null });
  const [state, setState] = useState<{ kind: 'idle' | 'sending' | 'confirm' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const sending = state.kind === 'sending';
  const saveRef = useRef<HTMLButtonElement>(null);
  const set = (patch: Partial<TestDraft>) => setD((x) => ({ ...x, ...patch }));
  const q = testQuery(d.filter);
  const res = testResults(d, trades);
  const save = async () => {
    setState({ kind: 'sending' });
    try {
      await onSave({ ...d, title: d.title.trim(), notes: d.notes?.trim() || null });
      await pulse(saveRef.current);
      onClose();
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't save the test.") });
    }
  };
  const remove = async () => {
    if (state.kind !== 'confirm') return setState({ kind: 'confirm' });
    setState({ kind: 'sending' });
    try {
      await onDelete!();
      onClose();
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't delete the test.") });
    }
  };

  return (
    <PageWindow open title={test ? 'Edit test' : 'New test'} status={sending ? 'Saving…' : state.kind === 'error' ? 'Not saved' : undefined} onClose={onClose}>
      <div className="moment-page">
        <article className="moment-page__sheet">
          <input className="moment-page__title lesson-title" aria-label="Test" placeholder="The question, e.g. 3 Touch in London" value={d.title} onChange={(e) => set({ title: e.target.value })} disabled={sending} autoFocus={!test} maxLength={120} />
          <h3>1 · Which trades count</h3>
          <TradeFilters trades={trades} filters={q} onChange={(f) => set({ filter: filterString(f) })} review={false} outcome={false} />
          <p className="small muted">
            {describeFilter(q)}: {res.backtests.length} backtest{res.backtests.length === 1 ? '' : 's'} and {res.live.length} live trade{res.live.length === 1 ? '' : 's'} so far.
          </p>
          <h3>2 · When to decide</h3>
          <div className="lesson-source">
            <label className="small">
              Backtests needed
              <input className="input input--sm" type="number" min={1} max={1000} inputMode="numeric" value={d.goal} onChange={(e) => set({ goal: Math.max(1, Math.round(Number(e.target.value) || DEFAULT_GOAL)) })} disabled={sending} />
            </label>
            <label className="small">
              Worth it at avg R (optional)
              <input className="input input--sm" type="number" step="0.1" inputMode="decimal" placeholder="e.g. 0.5" value={d.target ?? ''} onChange={(e) => set({ target: e.target.value === '' ? null : Number(e.target.value) })} disabled={sending} />
            </label>
          </div>
          <h3>3 · What you expect</h3>
          <textarea className="moment-page__text" rows={4} aria-label="Notes" placeholder="Your hypothesis and how you'll test it." value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} disabled={sending} />
          {test && (
            <>
              <h3>Verdict</h3>
              <span className="moment-page__group" role="radiogroup" aria-label="Verdict">
                {TEST_VERDICTS.map((v) => (
                  <button key={v} type="button" role="radio" aria-checked={d.verdict === v} className={`tag-toggle tag-toggle--neutral ${d.verdict === v ? 'is-active' : ''}`} onClick={() => set({ verdict: d.verdict === v ? null : v })} disabled={sending}>
                    {v}
                  </button>
                ))}
              </span>
            </>
          )}
          {state.kind === 'error' && (
            <p className="notice notice--error" role="alert">
              <Icon name="alert" size={14} /> {state.message}
            </p>
          )}
          {!live && <span className="small muted">Demo data: saved in this browser only.</span>}
        </article>
        <footer className="moment-page__foot">
          {onDelete && (
            <button className={`btn btn--ghost btn--sm ${state.kind === 'confirm' ? 'num-loss' : ''}`} onClick={() => void remove()} disabled={sending}>
              {state.kind === 'confirm' ? 'Delete it? Tap again' : 'Delete'}
            </button>
          )}
          <span style={{ marginRight: 'auto' }} />
          <button ref={saveRef} data-magnetic className="btn btn--primary btn--sm" onClick={() => void save()} disabled={sending || !d.title.trim()}>
            {sending ? (
              <>
                <Spinner /> Saving…
              </>
            ) : (
              'Save'
            )}
          </button>
        </footer>
      </div>
    </PageWindow>
  );
}

function TestDetail({ test, trades, services, onEdit, onVerdict, onLesson }: { test: StrategyTest; trades: StandardTrade[]; services: LessonServices; onEdit: () => void; onVerdict: (v: TestVerdict) => Promise<void>; onLesson: (id: string) => void }) {
  const q = testQuery(test.filter);
  const res = useMemo(() => testResults(test, trades), [test, trades]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const done = res.backtests.length >= test.goal;
  const hitTarget = test.target !== null && res.bt.avgR !== null && res.bt.avgR >= test.target;
  const curve = (list: StandardTrade[]) => list.reduce<{ date: string; r: number; tradeR: number }[]>((a, t) => [...a, { date: t.trade_date, tradeR: t.result_r, r: Math.round(((a.at(-1)?.r ?? 0) + t.result_r) * 100) / 100 }], []);
  const points = curve(res.backtests);
  const livePoints = curve(res.live);
  const rows: [string, (s: TradeSummary) => string][] = [
    ['Trades', (s) => String(s.count)],
    ['Win rate', (s) => ratio(s.winRate)],
    ['Avg R', (s) => (s.avgR === null ? '—' : fmtR(s.avgR))],
    ['Net R', (s) => (s.count ? fmtR(s.netR) : '—')],
    ['Profit factor', (s) => num(s.profitFactor)],
  ];
  const adopt = async () => {
    setBusy(true);
    try {
      await onVerdict('Adopt');
      const setup = q.dims.setup && !q.dims.setup.includes(FILTER_SEP) ? q.dims.setup : null;
      const lesson = await saveLesson({ title: test.title.replace(/,/g, ''), stage: 'Rule', setup, rule: `Trade it: ${describeFilter(q)}.`, from: 'Backtest', link: null, notes: test.notes }, null, services);
      onLesson(lesson.id);
    } catch (e) {
      setNote(plainError(e, "Couldn't adopt the test."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="panel lesson" aria-live="polite">
      <header className="lesson__head">
        <div className="lesson__titles">
          <span className="small muted">{test.verdict ?? (done ? 'Ready to decide' : 'Running')} · {describeFilter(q)}</span>
          <h2 className="lesson__title">{test.title}</h2>
          {test.notes && <p className="lesson__rule">{test.notes}</p>}
        </div>
        <div className="lesson__r">
          <span className="lesson__r-n">
            {res.backtests.length}
            <span className="muted">/{test.goal}</span>
          </span>
          <span className="small muted">backtests</span>
        </div>
      </header>

      <div className="test-bar" role="progressbar" aria-valuemin={0} aria-valuemax={test.goal} aria-valuenow={res.backtests.length} aria-label="Backtests logged">
        <span style={{ width: `${res.progress * 100}%` }} />
      </div>

      {services.log && (
        <div className="lesson__prompt">
          <span>{done ? 'Goal reached. Log more, or decide below.' : `${test.goal - res.backtests.length} to go.`}</span>
          <button className="btn btn--primary btn--sm" onClick={() => services.log!(prefillOf(q))}>
            + Log result
          </button>
        </div>
      )}

      <div className="table-wrap">
        <table className="table test-table">
          <thead>
            <tr>
              <th />
              <th className="num">Backtest</th>
              <th className="num">Live</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, fmt]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td className="num">{fmt(res.bt)}</td>
                <td className="num">{fmt(res.lv)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {test.target !== null && res.bt.count > 0 && (
        <p className="small">
          Worth it at {fmtR(test.target)} a trade: backtests average <span className={`strong ${hitTarget ? 'num-win' : 'num-loss'}`}>{fmtR(res.bt.avgR ?? 0)}</span>
          {hitTarget ? ' ✓' : ''}.
        </p>
      )}

      {points.length > 1 && (
        <section>
          <h3 className="lesson__sub">{livePoints.length ? 'Equity: backtest vs live, trade by trade' : 'Backtest equity'}</h3>
          <EquityCurve
            points={points}
            height={180}
            label="Backtest"
            compare={livePoints.length ? { points: livePoints, label: 'Live' } : undefined}
            ariaLabel={`Equity for ${test.title}: backtests ${fmtR(res.bt.netR)} over ${res.bt.count} trades${livePoints.length ? `, live ${fmtR(res.lv.netR)} over ${res.lv.count}` : ''}`}
          />
        </section>
      )}

      {done && !test.verdict && (
        <div className="lesson__prompt">
          <span>Decide: adopt makes it a rule in your Lab.</span>
          <span className="test-verdicts">
            <button className="btn btn--primary btn--sm" onClick={() => void adopt()} disabled={busy}>
              {busy ? <Spinner /> : 'Adopt'}
            </button>
            <button className="btn btn--sm" onClick={() => void onVerdict('Keep testing')} disabled={busy}>
              Keep testing
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => void onVerdict('Drop')} disabled={busy}>
              Drop
            </button>
          </span>
        </div>
      )}
      {note && (
        <p className="notice notice--error" role="alert">
          <Icon name="alert" size={14} /> {note}
        </p>
      )}

      <section>
        <h3 className="lesson__sub">Results</h3>
        {res.backtests.length ? (
          <ul className="lesson__list">
            {[...res.backtests].reverse().slice(0, 30).map((t) => (
              <li key={t.id}>
                <div>
                  <span className="small">{fmtDate(t.trade_date)}</span>
                  <span className="strong">{t.currency_pair}</span>
                  <span className="small muted">{t.setup}</span>
                  <span className={`num ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="small muted">No backtests match yet. Log one with + Log result, or mark trades as Backtest in Notion.</p>
        )}
        {res.backtests.length > 30 && <p className="small muted">And {res.backtests.length - 30} more.</p>}
      </section>

      <footer className="lesson__foot">
        <button className="btn btn--sm" onClick={onEdit}>
          Edit
        </button>
        <a className="link small" href={journalLink({ dims: q.dims, from: q.from, to: q.to, tag: q.tag }, '#/performance')} onClick={() => setAnalyseMode(['backtest'], [test.id])}>
          Open in Analyse
        </a>
        {test.source.recordUrl && (
          <a className="link small" href={test.source.recordUrl} target="_blank" rel="noreferrer">
            Open in Notion <Icon name="external" size={12} />
          </a>
        )}
      </footer>
    </article>
  );
}

/** Lab › Tests: a question, its backtests against live trades, then a verdict. */
export function TestsView({ trades, tests, services, reload, onLesson }: { trades: StandardTrade[]; tests: StrategyTest[]; services: LessonServices; reload: () => Promise<void>; onLesson: (id: string) => void }) {
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(location.hash.split('?')[1] ?? '').get('test'));
  const [editing, setEditing] = useState<{ test: StrategyTest | null } | null>(null);
  const store = { repo: services.tests, sync: services.sync, live: services.live };
  const list = [...tests].sort((a, b) => Number(!!a.verdict) - Number(!!b.verdict) || a.title.localeCompare(b.title));
  const shown = list.find((t) => t.id === selected) ?? list[0] ?? null;
  const select = (t: StrategyTest) => {
    setSelected(t.id);
    history.replaceState(null, '', `#/lab?test=${encodeURIComponent(t.id)}`);
  };
  const save = async (d: TestDraft, existing: StrategyTest | null) => {
    const saved = await saveCentreRow<StrategyTest>('tests', 'Tests', d, existing, store, COLUMNS);
    await reload();
    select(saved);
  };

  return (
    <>
      {tests.length === 0 ? (
        <div className="empty-state panel">
          <span className="empty-state__icon">
            <Icon name="target" size={20} />
          </span>
          <h2 className="section-title">Your first test</h2>
          <p className="muted">
            Pick which trades to test (a setup, a session, a pair), how many backtests you need, and log results as you go. Tradelens sets them against your live trades so you can decide.
            {services.live && ' Tests save to a Tests database in your Trading Centre.'}
          </p>
          <button className="btn btn--primary" onClick={() => setEditing({ test: null })}>
            + New test
          </button>
        </div>
      ) : (
        <div className="lab-grid">
          <section className="panel lab-list" aria-label="Tests">
            <button className="btn btn--primary btn--sm" onClick={() => setEditing({ test: null })}>
              + New test
            </button>
            {list.map((t) => {
              const res = testResults(t, trades);
              return (
                <button key={t.id} className={`lab-item test-item ${shown?.id === t.id ? 'is-active' : ''}`} onClick={() => select(t)} aria-current={shown?.id === t.id}>
                  <Ring value={res.progress} label={`${res.backtests.length} of ${t.goal} backtests`} />
                  <span className="test-item__text">
                    <span className="strong">{t.title}</span>
                    <span className="small muted">
                      {t.verdict ?? `${res.backtests.length}/${t.goal}`}
                      {res.bt.avgR !== null && (
                        <>
                          {' · '}
                          <span className={`strong ${signTone(res.bt.avgR)}`}>{fmtR(res.bt.avgR)}</span> avg
                        </>
                      )}
                      {res.lv.avgR !== null && ` · live ${fmtR(res.lv.avgR)}`}
                    </span>
                  </span>
                </button>
              );
            })}
          </section>
          {shown && (
            <TestDetail
              key={shown.id}
              test={shown}
              trades={trades}
              services={services}
              onEdit={() => setEditing({ test: shown })}
              onVerdict={(verdict) => save({ ...shown, verdict }, shown)}
              onLesson={onLesson}
            />
          )}
        </div>
      )}
      {editing && (
        <TestWindow
          test={editing.test}
          trades={trades}
          live={services.live}
          onClose={() => setEditing(null)}
          onSave={(d) => save(d, editing.test)}
          onDelete={
            editing.test
              ? async () => {
                  await deleteCentreRow(editing.test!, store);
                  setSelected(null);
                  await reload();
                }
              : undefined
          }
        />
      )}
    </>
  );
}
