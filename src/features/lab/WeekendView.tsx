import { useEffect, useMemo, useState } from 'react';
import { strategySetups } from '../../domain/analytics/strategy';
import { textDoc } from '../../domain/pages/pages';
import { tagGroups } from '../../domain/tags/tags';
import { uniquePairs } from '../../domain/trades/pair';
import { tradeStatus } from '../../domain/trades/status';
import type { StandardTrade } from '../../domain/trades/types';
import {
  blankRow,
  blankWeekend,
  compare,
  COMPARE_LABEL,
  score,
  stepFor,
  weekOf,
  weekTrades,
  type Bias,
  type Rank,
  type WatchRow,
  type Weekend,
} from '../../domain/weekend/weekend';
import type { PageStore } from '../../sources/http/pages';
import { Icon } from '../../ui/primitives';
import { PairPicker } from '../../ui/PairPicker';
import { TagPicker } from '../../ui/TagPicker';
import { useClips } from '../clips/ClipsProvider';
import { StepBar, type WeekStep } from '../review/WeeklyFlow';

const BIASES: Bias[] = ['Long', 'Short', 'Neutral'];
const RANKS: Rank[] = ['A', 'B', 'C'];
const rowId = (week: string) => `weekend:${week}`;
const smbId = (week: string) => `smb-${week}`;
const fmtWeek = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
// The Wednesday n days on scores its own week, so weekOf gives that week's Monday.
const shift = (monday: string, n: number) => weekOf(new Date(new Date(`${monday}T12:00:00`).getTime() + (n + 2) * 86_400_000));

/** Options for a plan category: the tags your trades already use in columns with that name. */
function categoryTags(trades: StandardTrade[], match: RegExp): string[] {
  const out = new Set<string>();
  for (const g of tagGroups(trades)) if (match.test(g.label)) for (const t of trades) for (const v of g.values(t)) out.add(v);
  return [...out].sort((a, b) => a.localeCompare(b));
}

function Pills<T extends string>({ label, options, value, onChange, disabled }: { label: string; options: T[]; value: T | null; onChange: (v: T | null) => void; disabled?: boolean }) {
  return (
    <div className="weekend-pills" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o} type="button" className={`tag-toggle tag-toggle--neutral ${value === o ? 'is-active' : ''}`} aria-pressed={value === o} disabled={disabled} onClick={() => onChange(value === o ? null : o)}>
          {o}
        </button>
      ))}
    </div>
  );
}

/** Lab › Weekend: Friday scan, Saturday forecast (locked), Sunday SMB with Mark, then the week's score. */
export function WeekendView({ store, trades }: { store: PageStore; trades: StandardTrade[] }) {
  const [week, setWeek] = useState(() => weekOf());
  const [step, setStep] = useState(stepFor);
  const [, bump] = useState(0);
  useEffect(() => store.subscribe(() => bump((n) => n + 1)), [store]);
  const clipsApi = useClips();

  const w: Weekend = (store.get(rowId(week))?.props.weekend as Weekend | undefined) ?? blankWeekend(week);
  const save = (next: Weekend) => store.save({ id: rowId(week), kind: 'body', title: '', type: 'weekend', day: week, doc: [], text: '', props: { weekend: next } });
  const setRow = (id: string, patch: Partial<WatchRow>) => save({ ...w, rows: w.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const drop = (id: string) => save({ ...w, rows: w.rows.filter((r) => r.id !== id) });

  const pairs = useMemo(() => uniquePairs(trades.map((t) => t.currency_pair)), [trades]);
  const setups = useMemo(() => strategySetups(trades).map((s) => s.label), [trades]);
  const tags = useMemo(() => ({ htf: categoryTags(trades, /htf|context/i), structure: categoryTags(trades, /structure/i), trigger: categoryTags(trades, /entry|trigger/i) }), [trades]);

  const [adding, setAdding] = useState('');
  const add = (pair: string, fromMark = false) => {
    if (!pair || w.rows.some((r) => r.pair === pair && !!r.fromMark === fromMark)) return;
    save({ ...w, rows: [...w.rows, blankRow(pair, fromMark)] });
    setAdding('');
  };

  const locked = !!w.lockedAt;
  const mine = w.rows.filter((r) => !r.fromMark);
  const watch = mine.filter((r) => r.bias);
  const planned = watch.filter((r) => r.rank);
  const sunday = w.rows.filter((r) => r.mark || r.fromMark);
  const s = score(w, trades);
  const steps: WeekStep[] = [
    { label: 'Friday · scan', done: watch.length > 0, detail: `${watch.length} flagged` },
    { label: 'Saturday · forecast', done: locked, detail: locked ? 'Locked' : `${planned.length} of ${watch.length} planned` },
    { label: 'Sunday · SMB', done: sunday.length > 0 && !!w.gaps.trim(), detail: `${sunday.length} compared` },
    { label: 'Week · score', done: w.rows.every((r) => r.setupCame != null) && w.rows.length > 0, detail: `${s.came} gave a setup` },
  ];

  const saveGaps = () => {
    const id = smbId(week);
    const was = store.get(id);
    store.save({ id, kind: 'page', title: `SMB · week of ${fmtWeek(week)}`, type: 'SMB', day: was?.day ?? week, doc: textDoc(w.gaps), text: w.gaps, props: was?.props ?? {} });
  };
  const weekClips = (clipsApi?.clips ?? []).filter((c) => c.page_id === smbId(week));

  return (
    <div className="weekend">
      <header className="weekend__head">
        <div>
          <h2 className="weekend__title">Week of {fmtWeek(week)}</h2>
          <p className="small muted">One watchlist, built Friday to Sunday. Lock Saturday's list before you watch Mark.</p>
        </div>
        <div className="weekend__nav">
          <button className="btn btn--sm btn--ghost" aria-label="Previous week" onClick={() => setWeek(shift(week, -7))}>
            ‹
          </button>
          <button className="btn btn--sm btn--ghost" onClick={() => setWeek(weekOf())} disabled={week === weekOf()}>
            This weekend
          </button>
          <button className="btn btn--sm btn--ghost" aria-label="Next week" onClick={() => setWeek(shift(week, 7))}>
            ›
          </button>
        </div>
      </header>

      <StepBar label="Weekend steps" steps={steps} active={step} onPick={setStep} />

      {step === 0 && (
        <section className="panel weekend__step">
          <p className="small muted">Markets are still open: just flag what looks good, with a direction and one line on why. No levels yet.</p>
          <div className="weekend__add">
            <PairPicker value={adding} options={pairs} onChange={(p) => add(p)} label="Add a pair" placeholder="Add a pair…" disabled={locked} />
          </div>
          {mine.length === 0 && <p className="muted">No pairs yet. Add the ones worth a look this weekend.</p>}
          <ul className="weekend__rows">
            {mine.map((r) => (
              <li key={r.id} className="weekend-row">
                <strong className="weekend-row__pair">{r.pair}</strong>
                <Pills label={`${r.pair} direction`} options={BIASES} value={r.bias} onChange={(bias) => setRow(r.id, { bias })} disabled={locked} />
                <input className="input" placeholder="Why it's worth a look" value={r.why} onChange={(e) => setRow(r.id, { why: e.target.value })} disabled={locked} aria-label={`${r.pair}: why`} />
                {!locked && (
                  <button className="btn btn--sm btn--ghost" aria-label={`Remove ${r.pair}`} onClick={() => drop(r.id)}>
                    <Icon name="x" size={14} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {step === 1 && (
        <section className="panel weekend__step">
          <p className="small muted">For each flagged pair: the context, the setup and its trigger, written as “if this, then that”, and what would cancel it. Rank A to C.</p>
          {watch.length === 0 && <p className="muted">Flag pairs with a direction on Friday first.</p>}
          {watch.map((r) => (
            <details key={r.id} className="weekend-plan" open={!r.rank && !locked}>
              <summary>
                <strong>{r.pair}</strong> <span className="muted">{r.bias}</span> {r.rank && <span className="pill">{r.rank}</span>} <span className="small muted">{r.setup}</span>
              </summary>
              <fieldset disabled={locked} className="weekend-plan__body">
                <TagPicker label="HTF context" tone="neutral" options={tags.htf} value={r.htf} onChange={(htf) => setRow(r.id, { htf })} />
                <TagPicker label="Structure" tone="neutral" options={tags.structure} value={r.structure} onChange={(structure) => setRow(r.id, { structure })} />
                <div className="daily-field">
                  <span className="label">Setup</span>
                  {setups.length ? (
                    <Pills label={`${r.pair} setup`} options={setups} value={r.setup || null} onChange={(v) => setRow(r.id, { setup: v ?? '' })} />
                  ) : (
                    <input className="input" aria-label={`${r.pair} setup`} value={r.setup} onChange={(e) => setRow(r.id, { setup: e.target.value })} />
                  )}
                </div>
                <TagPicker label="Entry trigger" tone="neutral" options={tags.trigger} value={r.trigger} onChange={(trigger) => setRow(r.id, { trigger })} />
                <label className="daily-field">
                  <span className="label">If… then…</span>
                  <textarea className="textarea" rows={2} placeholder="If price taps the hook point and gives a high test, I short" value={r.ifThen} onChange={(e) => setRow(r.id, { ifThen: e.target.value })} />
                </label>
                <label className="daily-field">
                  <span className="label">Invalid if</span>
                  <input className="input" value={r.invalid} onChange={(e) => setRow(r.id, { invalid: e.target.value })} />
                </label>
                <div className="daily-field">
                  <span className="label">Rank</span>
                  <Pills label={`${r.pair} rank`} options={RANKS} value={r.rank} onChange={(rank) => setRow(r.id, { rank })} />
                </div>
              </fieldset>
            </details>
          ))}
          <footer className="weekend__foot">
            {locked ? (
              <p className="small muted">
                <Icon name="check" size={12} /> Locked {new Date(w.lockedAt!).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}. Your read stays as it was before Sunday.
              </p>
            ) : (
              <button className="btn btn--primary" disabled={!watch.length} onClick={() => (save({ ...w, lockedAt: new Date().toISOString() }), setStep(2))}>
                Lock my list
              </button>
            )}
          </footer>
        </section>
      )}

      {step === 2 && (
        <section className="panel weekend__step">
          {!locked ? (
            <div className="weekend__gate">
              <p>Lock Saturday's list first, so Mark's breakdown doesn't shape your own read.</p>
              <button className="btn btn--primary" onClick={() => setStep(1)}>
                Go to Saturday
              </button>
            </div>
          ) : (
            <>
              <p className="small muted">As Mark goes through his list, add his read beside yours. Pairs he covers that you didn't go in as Missed.</p>
              <div className="table-wrap">
                <table className="weekend-compare">
                  <thead>
                    <tr>
                      <th>Pair</th>
                      <th>You</th>
                      <th>Mark</th>
                      <th>His note</th>
                      <th>Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {w.rows.filter((r) => r.fromMark || r.bias).map((r) => {
                      const c = compare(r);
                      return (
                        <tr key={r.id}>
                          <td>
                            <strong>{r.pair}</strong>
                          </td>
                          <td>{r.fromMark ? '—' : `${r.bias}${r.rank ? ` · ${r.rank}` : ''}`}</td>
                          <td>
                            {r.mark ? (
                              <Pills label={`Mark on ${r.pair}`} options={BIASES} value={r.mark.bias} onChange={(bias) => setRow(r.id, { mark: { ...r.mark!, bias } })} />
                            ) : (
                              <button className="btn btn--sm" onClick={() => setRow(r.id, { mark: { bias: null, note: '' } })}>
                                He covered it
                              </button>
                            )}
                          </td>
                          <td>{r.mark && <input className="input" value={r.mark.note} aria-label={`Mark's note on ${r.pair}`} onChange={(e) => setRow(r.id, { mark: { ...r.mark!, note: e.target.value } })} />}</td>
                          <td>
                            <span className={`weekend-tag weekend-tag--${c}`}>{COMPARE_LABEL[c]}</span>
                            {r.fromMark && (
                              <button className="btn btn--sm btn--ghost" aria-label={`Remove ${r.pair}`} onClick={() => drop(r.id)}>
                                <Icon name="x" size={12} />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="weekend__add">
                <PairPicker value={adding} options={pairs} onChange={(p) => add(p, true)} label="Add a pair Mark covered that you didn't have" placeholder="Mark had a pair you didn't…" />
              </div>
              <label className="daily-field">
                <span className="label">Gaps: what did he see that you didn't, and what will you watch for this week?</span>
                <textarea className="textarea" rows={4} value={w.gaps} onChange={(e) => save({ ...w, gaps: e.target.value })} onBlur={() => w.gaps.trim() && saveGaps()} />
              </label>
              <div className="weekend__foot">
                {clipsApi && (
                  <button className="btn btn--sm" disabled={clipsApi.recording} onClick={() => (saveGaps(), clipsApi.start(smbId(week)))}>
                    <Icon name="video" size={14} /> Clip
                  </button>
                )}
                <span className="small muted">Gaps and clips are saved to Knowledge as “SMB · week of {fmtWeek(week)}”.</span>
              </div>
              {weekClips.length > 0 && (
                <ul className="weekend__clips">
                  {weekClips.map((c) => (
                    <li key={c.id}>
                      <button className="link" onClick={() => clipsApi?.open(c)}>
                        <Icon name="video" size={12} /> {c.title || 'Clip'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      )}

      {step === 3 && (
        <section className="panel weekend__step">
          <div className="weekend-score">
            <div><strong>{s.came}</strong><span className="small muted">gave a setup</span></div>
            <div><strong>{s.mine}</strong><span className="small muted">you had</span></div>
            <div><strong>{s.mark}</strong><span className="small muted">Mark had</span></div>
            <div><strong>{s.taken}</strong><span className="small muted">you took</span></div>
          </div>
          <p className="small muted">For each pair: did it give the setup this week? Trades on the pair this week show beside it.</p>
          <ul className="weekend__rows">
            {w.rows.filter((r) => r.fromMark || r.bias).map((r) => {
              const ts = weekTrades(trades, week, r.pair);
              return (
                <li key={r.id} className="weekend-row">
                  <strong className="weekend-row__pair">{r.pair}</strong>
                  <span className={`weekend-tag weekend-tag--${compare(r)}`}>{COMPARE_LABEL[compare(r)]}</span>
                  <Pills label={`${r.pair}: gave a setup?`} options={['Setup came', 'No setup']} value={r.setupCame == null ? null : r.setupCame ? 'Setup came' : 'No setup'} onChange={(v) => setRow(r.id, { setupCame: v == null ? null : v === 'Setup came' })} />
                  <span className="small muted">{ts.map((t) => `${tradeStatus(t) === 'missed' ? 'Missed' : 'Taken'} ${t.trade_date.slice(5, 10)} ${t.result_r ? `${t.result_r > 0 ? '+' : ''}${t.result_r}R` : ''}`).join(' · ') || 'No trades'}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
