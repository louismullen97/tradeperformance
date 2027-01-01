import { useContext, useEffect, useMemo, useState } from 'react';
import { journalLink } from '../../domain/journal/journalQuery';
import {
  byMonth, byQuarter, changes, coverage, dataGaps, inReviewWindow, inYear, missedReport, reviewYear, setupReport, setupsOf, THIN_MONTH,
  type Slice, type WhatIf,
} from '../../domain/review/year';
import { mirrored } from '../../domain/sync/mirror';
import { isMissed, isTaken } from '../../domain/trades/status';
import type { TradeRepository } from '../../domain/trades/repository';
import type { StandardTrade } from '../../domain/trades/types';
import { fmtR } from '../../ui/primitives';
import { LessonsContext, saveLesson } from '../lab/saveLesson';
import { StepBar } from './WeeklyFlow';

const KEY = 'tradelens.yearReview.v1';
type YearState = { picked: string[]; done?: string; saved?: string[] };
const readAll = (): Record<string, YearState> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
};
const writeYear = (year: number, s: YearState) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [year]: s }));
    mirrored(KEY, localStorage);
  } catch {
    /* storage unavailable */
  }
};
const todayIso = () => new Date().toLocaleDateString('en-CA');
const tone = (r: number) => (r > 0 ? 'num-gain' : r < 0 ? 'num-loss' : '');
const pct = (n: number | null) => (n === null ? '–' : `${Math.round(n * 100)}%`);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** "Your 2026 review is ready": shown on every Review tab from mid-December through January, until the year is marked complete. */
export function YearBanner() {
  const today = todayIso();
  const year = reviewYear(today);
  if (!inReviewWindow(today) || readAll()[year]?.done) return null;
  return (
    <a className="panel year-banner" href="#/review/year">
      <span>
        <b>Your {year} review is ready</b>
        <span className="small muted"> · Check the data, find where each setup's edge was, and pick rules for {year + 1}.</span>
      </span>
      <span className="btn btn--primary btn--sm">Open</span>
    </a>
  );
}

const STEPS = ['Check the data', 'Year at a glance', 'Setups', 'Missed trades', 'Rules', 'Report'];

/** Review → Yearly: six steps from "is the data complete?" to rules for next year. Backtests are left out. */
export function YearReview({ trades: repo }: { trades: TradeRepository }) {
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  useEffect(() => void repo.list().then(setAll), [repo]);
  const [year, setYear] = useState(() => reviewYear(todayIso()));
  const [state, setState] = useState<YearState>(() => readAll()[year] ?? { picked: [] });
  useEffect(() => setState(readAll()[year] ?? { picked: [] }), [year]);
  const save = (s: YearState) => (setState(s), writeYear(year, s));
  const [step, setStep] = useState(0);
  const [setup, setSetup] = useState<string | null>(null);
  const lessons = useContext(LessonsContext);

  const yearTrades = useMemo(() => inYear(all ?? [], year), [all, year]);
  const taken = useMemo(() => yearTrades.filter(isTaken), [yearTrades]);
  const missed = useMemo(() => yearTrades.filter(isMissed), [yearTrades]);
  const gaps = useMemo(() => dataGaps(yearTrades), [yearTrades]);
  const setups = useMemo(() => setupsOf(taken), [taken]);
  const reports = useMemo(() => setups.map((s) => setupReport(taken, s)), [taken, setups]);
  const missedRep = useMemo(() => missedReport(missed), [missed]);
  const years = useMemo(() => [...new Set((all ?? []).map((t) => Number(t.trade_date.slice(0, 4))))].filter((y) => y <= reviewYear(todayIso())).sort((a, b) => b - a), [all]);
  if (!all) return null;

  const covT = coverage(yearTrades, gaps, 'taken');
  const covM = coverage(yearTrades, gaps, 'missed');
  const rules: WhatIf[] = [...reports.flatMap((r) => r.whatIfs), ...missedRep.whatIfs];
  const picked = rules.filter((w) => state.picked.includes(w.id));
  const toggle = (id: string) => save({ ...state, picked: state.picked.includes(id) ? state.picked.filter((x) => x !== id) : [...state.picked, id] });
  const netYear = taken.reduce((a, t) => a + t.result_r, 0);
  const pickedNet = picked.filter((w) => w.kind !== 'take').reduce((a, w) => a + w.net, 0);
  const rep = reports.find((r) => r.setup === (setup ?? setups[0]));

  const saveRules = () => {
    if (!lessons) return;
    const saved = picked.filter((w) => !state.saved?.includes(w.id));
    for (const w of saved)
      saveLesson({ title: w.text, stage: 'Rule', setup: w.setup, rule: null, link: null, from: `${year} year review`, notes: `Testing in ${year + 1}. In ${year}: ${how(w)}, ${fmtR(w.net)} net. Measured on the same trades it came from, so it will look better than it is.` }, null, lessons);
    save({ ...state, saved: [...(state.saved ?? []), ...saved.map((w) => w.id)] });
  };

  const savePdf = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    const top = [...reports].sort((a, b) => b.net - a.net);
    w.document.write(`<!doctype html><meta charset="utf-8"><title>${year} year review</title><style>body{font:14px/1.5 -apple-system,system-ui,sans-serif;max-width:720px;margin:40px auto;color:#1d1d1f}h1{font-size:28px;margin:0 0 4px}h2{font-size:17px;margin:24px 0 6px}td{padding:4px 8px;border-bottom:1px solid #e5e5ea}.m{color:#6e6e73}</style>
<h1>${year} year review</h1><p class="m">${taken.length} taken trades · ${fmtR(netYear)} · data ${pct(covT.pct)} complete (missed ${pct(covM.pct)})</p>
<h2>Setups</h2><table>${top.map((r) => `<tr><td>${esc(r.setup)}</td><td>${r.n} trades</td><td>won ${fmtR(r.won)}</td><td>lost ${fmtR(r.lost)}</td><td><b>${fmtR(r.net)}</b></td></tr>`).join('')}</table>
<h2>Missed trades</h2><p>${missedRep.n} missed · winners would have made ${fmtR(missedRep.left)} (hypothetical)${missedRep.reasons[0] ? ` · top reason: ${esc(missedRep.reasons[0].label)}` : ''}</p>
<h2>Rules for ${year + 1}</h2><ol>${picked.map((x) => `<li>${esc(x.text)} <span class="m">(${fmtR(x.net)} in ${year})</span></li>`).join('') || '<li class="m">None picked</li>'}</ol>
<p class="m">What-if numbers are measured on the same trades the rules came from, so they look better than they will be.</p>`);
    w.document.close();
    setTimeout(() => w.print(), 200);
  };

  const steps = STEPS.map((label, i) => ({ label, done: i < step || !!state.done }));
  const WhatIfRow = ({ w }: { w: WhatIf }) => (
    <label className="year-wi">
      <input type="checkbox" checked={state.picked.includes(w.id)} onChange={() => toggle(w.id)} />
      <span>
        <b>{w.text}</b>
        <span className="small muted">
          <span className={`year-chip year-chip--${w.kind}`}>{w.kind === 'pre' ? 'pre-trade' : w.kind === 'after' ? 'management' : 'take'}</span> {how(w)}
        </span>
      </span>
      <b className={`year-wi__net ${tone(w.net)}`}>{fmtR(w.net)}</b>
    </label>
  );

  const months = byMonth(taken);
  const quarters = byQuarter(taken);
  const maxM = Math.max(1, ...months.map((m) => Math.abs(m.r)));
  const flags = changes(taken, missed);

  return (
    <div className="year-review">
      <div className="year-review__head">
        <h2 className="section-title">{year} year review</h2>
        {years.length > 1 && (
          <label className="small muted">
            Previous{' '}
            <select className="input input--sm" value={year} onChange={(e) => (setYear(Number(e.target.value)), setStep(0))}>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                  {readAll()[y]?.done ? ' ✓' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <StepBar label="Year review steps" steps={steps} active={step} onPick={setStep} />

      {step === 0 && (
        <section className="panel year-panel">
          <h3>Check the data</h3>
          <p className="section-sub">Every number after this depends on trades being fully tagged. Fix the gaps first, or carry on: each report shows how complete the data is.</p>
          <div className="year-cov">
            {([['Taken', covT], ['Missed', covM]] as const).map(([l, c]) => (
              <div key={l}>
                <div className="year-cov__top">
                  <b>{l} trades · {c.total}</b>
                  <b className={c.pct >= 0.95 ? 'num-gain' : 'year-warn'}>{pct(c.pct)} complete</b>
                </div>
                <div className="year-meter"><i style={{ width: `${c.pct * 100}%` }} className={c.pct >= 0.95 ? 'is-ok' : ''} /></div>
              </div>
            ))}
          </div>
          <ul className="year-gaps">
            {gaps.map((g) => (
              <li key={g.key}>
                <span className={`year-gaps__n ${g.trades.length ? 'year-warn' : 'num-gain'}`}>{g.trades.length}</span>
                <span className="year-gaps__label">{g.label}</span>
                {g.trades.length ? (
                  <a className="btn btn--sm" href={journalLink({ dims: {}, ids: g.trades.map((t) => t.id).join('|'), trade: g.trades[0].id })}>Fix</a>
                ) : (
                  <span className="small num-gain">Done</span>
                )}
              </li>
            ))}
          </ul>
          <p className="small muted">Fix opens those trades in the Journal, one page at a time: tag each one and press › for the next. Come back here when done.</p>
        </section>
      )}

      {step === 1 && (
        <>
          <section className="panel year-panel">
            <h3>{year} at a glance</h3>
            <div className="year-kpis">
              <div><span className="small muted">Net R</span><b className={tone(netYear)}>{fmtR(netYear)}</b></div>
              <div><span className="small muted">Taken trades</span><b>{taken.length}</b></div>
              <div><span className="small muted">Win rate</span><b>{pct(slicesWin(taken))}</b></div>
              <div><span className="small muted">Per trade</span><b className={tone(netYear)}>{taken.length ? fmtR(netYear / taken.length) : '–'}</b></div>
            </div>
            <h4 className="year-sub">R by month</h4>
            <div className="year-months">
              {months.map((m) => (
                <div key={m.label} className={m.n < THIN_MONTH ? 'is-thin' : ''} title={`${m.label}: ${m.n} trades, ${fmtR(m.r)}`}>
                  <span className={`small ${tone(m.r)}`}>{m.n ? fmtR(m.r) : ''}</span>
                  <i style={{ height: `${(Math.abs(m.r) / maxM) * 110 + 2}px` }} className={m.r < 0 ? 'is-loss' : ''} />
                  <span className="small muted">{m.label}</span>
                </div>
              ))}
            </div>
            <p className="small muted">Faded months have fewer than {THIN_MONTH} trades (before Taurus had full data, or quiet months).</p>
          </section>
          <div className="year-two">
            <section className="panel year-panel">
              <h3>By quarter</h3>
              <SliceTable rows={quarters} head="Quarter" thin={(q) => q.n < 10} />
            </section>
            <section className="panel year-panel">
              <h3>Changes worth noticing</h3>
              {flags.length ? flags.map((f, i) => <p key={i} className="year-flag"><b className={f.up ? 'num-gain' : 'num-loss'}>{f.up ? '↑' : '↓'}</b> {f.text}</p>) : <p className="muted">Nothing stood out. With a short year of data that's expected.</p>}
            </section>
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <div className="pill-row">
            {setups.map((s) => (
              <button key={s} type="button" className={`pill ${s === rep?.setup ? 'is-active' : ''}`} onClick={() => setSetup(s)}>{s}</button>
            ))}
          </div>
          {rep ? (
            <>
              <section className="panel year-panel">
                <h3>{rep.setup}</h3>
                <p className="section-sub">{rep.n} taken trades · {pct(rep.winRate)} win rate · {fmtR(rep.net / rep.n)} a trade</p>
                <div className="year-big">
                  <div className="is-won"><span className="small">Won</span><b className="num-gain">{fmtR(rep.won)}</b></div>
                  <div className="is-lost"><span className="small">Lost</span><b className="num-loss">{fmtR(rep.lost)}</b></div>
                  <div><span className="small">Net</span><b className={tone(rep.net)}>{fmtR(rep.net)}</b></div>
                </div>
              </section>
              <div className="year-two">
                <section className="panel year-panel">
                  <h3>Where the edge was</h3>
                  {(['Timeframe', 'Session'] as const).map((k) => rep.edge[k].length > 0 && (
                    <div key={k}>
                      <h4 className="year-sub">{k}</h4>
                      <SliceTable rows={rep.edge[k]} head={k} thin={(x) => x.n < 5} />
                    </div>
                  ))}
                </section>
                <section className="panel year-panel">
                  <h3>Where the losses came from</h3>
                  <p className="small muted">Tags on this setup's losers, by R lost, and how much more often they show on losers than winners.</p>
                  {rep.lossTags.length ? (
                    <div className="table-wrap">
                      <table className="year-table">
                        <thead><tr><th>Tag</th><th className="num">Losers</th><th className="num">R lost</th><th className="num">vs winners</th></tr></thead>
                        <tbody>
                          {rep.lossTags.map((x) => (
                            <tr key={x.kind + x.tag} className={x.losers < 3 ? 'is-thin' : ''}>
                              <td><span className={`year-chip year-chip--${x.kind}`}>{x.kind === 'pre' ? 'pre-trade' : 'management'}</span> {x.tag}</td>
                              <td className="num">{x.losers}</td>
                              <td className="num num-loss">{fmtR(x.rLost)}</td>
                              <td className="num">{x.lift === null ? 'losers only' : `${x.lift.toFixed(1)}×`}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="muted">No negative tags on these losers. Tag them in step 1 to see this.</p>}
                </section>
              </div>
              <section className="panel year-panel">
                <h3>What if?</h3>
                <p className="small muted">Tick the ones worth making a {year + 1} rule. Winners you'd have given up are counted. Only pre-trade tags can be "skip" rules: you can see them before you enter.</p>
                {rep.whatIfs.length ? rep.whatIfs.map((w) => <WhatIfRow key={w.id} w={w} />) : <p className="muted">No rule from at least 3 trades would have added R.</p>}
              </section>
            </>
          ) : <p className="muted">No taken trades in {year}.</p>}
        </>
      )}

      {step === 3 && (
        <>
          <section className="panel year-panel">
            <h3>Missed trades</h3>
            <p className="section-sub">{missedRep.n} missed trades. The winners would have made <b className="num-gain">{fmtR(missedRep.left)}</b> (net {fmtR(missedRep.net)} with the losers). Hypothetical: never added to your real totals.</p>
          </section>
          <div className="year-two">
            <section className="panel year-panel"><h3>Why you missed them</h3><SliceTable rows={missedRep.reasons} head="Reason" thin={(x) => x.n < 3} /></section>
            <section className="panel year-panel"><h3>By setup</h3><SliceTable rows={missedRep.setups} head="Setup" thin={(x) => x.n < 3} /></section>
          </div>
          <section className="panel year-panel">
            <h3>What if?</h3>
            <p className="small muted">Missed setups with a positive tag that would have paid: rules worth testing to take them.</p>
            {missedRep.whatIfs.length ? missedRep.whatIfs.map((w) => <WhatIfRow key={w.id} w={w} />) : <p className="muted">No pattern from at least 3 missed trades.</p>}
          </section>
        </>
      )}

      {step === 4 && (
        <section className="panel year-panel">
          <h3>Your {year + 1} rules</h3>
          <div className="year-kpis">
            <div><span className="small muted">Rules picked</span><b>{picked.length}</b></div>
            <div><span className="small muted">{year} with the skip/cut rules</span><b className={tone(netYear + pickedNet)}>{fmtR(netYear + pickedNet)}</b></div>
            <div><span className="small muted">Change</span><b className={tone(pickedNet)}>{fmtR(pickedNet)}</b></div>
          </div>
          {picked.length ? picked.map((w) => <WhatIfRow key={w.id} w={w} />) : <p className="muted">Nothing ticked yet: tick rules in Setups or Missed trades.</p>}
          <p className="small muted">Rules can overlap, so the change is an upper bound. They're measured on the same trades they came from, so they'll look better than they will be. Each saves as a Rule in Knowledge marked "testing in {year + 1}".</p>
          <button className="btn btn--primary btn--sm" disabled={!lessons || !picked.some((w) => !state.saved?.includes(w.id))} onClick={saveRules}>
            {picked.length && picked.every((w) => state.saved?.includes(w.id)) ? 'Saved to Knowledge' : 'Save rules to Knowledge'}
          </button>
        </section>
      )}

      {step === 5 && (
        <section className="panel year-panel">
          <h3>{year}: {fmtR(netYear)} from {taken.length} trades</h3>
          <ul className="year-report">
            {[...reports].sort((a, b) => b.net - a.net).slice(0, 3).map((r) => (
              <li key={r.setup}>{r.setup}: won {fmtR(r.won)}, lost {fmtR(r.lost)}, net <b className={tone(r.net)}>{fmtR(r.net)}</b>{r.lossTags[0] ? `. Most costly tag: ${r.lossTags[0].tag} (${fmtR(r.lossTags[0].rLost)}).` : '.'}</li>
            ))}
            <li>Missed trades left {fmtR(missedRep.left)} on the table{missedRep.reasons[0] ? `, most often: ${missedRep.reasons[0].label}` : ''}.</li>
            <li>Rules for {year + 1}: {picked.length ? picked.map((w) => w.text).join('; ') : 'none picked'}.</li>
          </ul>
          <p className="small muted">Data: taken {pct(covT.pct)} complete, missed {pct(covM.pct)} complete.</p>
          <div className="year-actions">
            <button className="btn btn--sm" onClick={savePdf}>Save as PDF</button>
            <button className="btn btn--primary btn--sm" disabled={!!state.done} onClick={() => save({ ...state, done: todayIso() })}>
              {state.done ? `${year} complete ✓` : `Mark ${year} complete`}
            </button>
          </div>
        </section>
      )}

      <div className="week-next">
        {step > 0 && <button className="btn btn--ghost" onClick={() => setStep(step - 1)}>Back</button>}
        {step < STEPS.length - 1 && <button className="btn btn--primary" onClick={() => (setStep(step + 1), scrollTo({ top: 0 }))}>Next: {STEPS[step + 1]}</button>}
      </div>
    </div>
  );
}

const slicesWin = (ts: StandardTrade[]) => {
  const w = ts.filter((t) => t.result_r > 0).length, l = ts.filter((t) => t.result_r < 0).length;
  return w + l ? w / (w + l) : null;
};

const how = (w: WhatIf) =>
  w.kind === 'take'
    ? `${w.n} missed trades, ${w.lostW} of them losers`
    : w.kind === 'after'
      ? `saves ${w.avoidL} loser${w.avoidL === 1 ? '' : 's'} (${fmtR(w.avoidR)}) at best break-even`
      : `avoids ${w.avoidL} loser${w.avoidL === 1 ? '' : 's'} (${fmtR(w.avoidR)})${w.lostW ? `, gives up ${w.lostW} winner${w.lostW === 1 ? '' : 's'} (${fmtR(w.lostR)})` : ', gives up no winners'}`;

function SliceTable({ rows, head, thin }: { rows: Slice[]; head: string; thin: (s: Slice) => boolean }) {
  if (!rows.length) return <p className="muted">Nothing recorded.</p>;
  return (
    <div className="table-wrap">
      <table className="year-table">
        <thead><tr><th>{head}</th><th className="num">Trades</th><th className="num">Win rate</th><th className="num">Net R</th><th className="num">Per trade</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={thin(r) ? 'is-thin' : ''}>
              <td>{r.label}</td>
              <td className="num">{r.n}</td>
              <td className="num">{pct(r.winRate)}</td>
              <td className={`num ${tone(r.r)}`}>{fmtR(r.r)}</td>
              <td className="num">{r.n ? fmtR(r.r / r.n) : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
