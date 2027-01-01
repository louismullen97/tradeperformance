import { useContext, useEffect, useMemo, useState } from 'react';
import { journalLink } from '../../domain/journal/journalQuery';
import {
  BAD_DAY, byMonth, byQuarter, changes, coverage, CUT_AT, dataGaps, inReviewWindow, inYear, missedReport, plan, quality, reviewYear, riskReport, setupReport, setupsOf, SIZE_UP, THIN_MONTH, working,
  type Slice, type WhatIf,
} from '../../domain/review/year';
import { saveYearState, yearRules, yearStates, type YearState } from '../../domain/review/yearState';
import { isMissed, isTaken } from '../../domain/trades/status';
import type { TradeRepository } from '../../domain/trades/repository';
import type { StandardTrade } from '../../domain/trades/types';
import { fmtR, fmtRisk } from '../../ui/primitives';
import { LessonsContext, saveLesson } from '../lab/saveLesson';
import { StepBar } from './WeeklyFlow';

const todayIso = () => new Date().toLocaleDateString('en-CA');
const tone = (r: number) => (r > 0 ? 'num-gain' : r < 0 ? 'num-loss' : '');
const pct = (n: number | null) => (n === null ? '–' : `${Math.round(n * 100)}%`);
const per = (s: Slice) => (s.n ? fmtR(s.r / s.n) : '–');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** "Your 2026 review is ready": shown on every Review tab from mid-December through January, until the year is marked complete. */
export function YearBanner() {
  const today = todayIso();
  const year = reviewYear(today);
  if (!inReviewWindow(today) || yearStates()[year]?.done) return null;
  return (
    <a className="panel year-banner" href="#/review/year">
      <span>
        <b>Your {year} review is ready</b>
        <span className="small muted"> · Check the data, find what worked and what cost you, and set rules for {year + 1}.</span>
      </span>
      <span className="btn btn--primary btn--sm">Open</span>
    </a>
  );
}

const KIND: Record<WhatIf['kind'], string> = { pre: 'skip', after: 'cut early', lean: 'size up', take: 'take' };
const how = (w: WhatIf) =>
  w.kind === 'take'
    ? `${plural(w.n, 'missed trade')} you could have taken (${w.lostW} losers), counted at ${Math.round((w.haircut ?? 0.4) * 100)}% of the hypothetical R`
    : w.kind === 'lean'
      ? `${plural(w.n, 'trade')} at ${SIZE_UP}× risk`
      : w.kind === 'after'
        ? `saves ${plural(w.avoidL, 'loser')} (cut at ${fmtR(CUT_AT)})${w.lostW ? `, cuts ${plural(w.lostW, 'winner')} (${fmtR(w.lostR)})` : ''}`
        : `avoids ${plural(w.avoidL, 'loser')} (${fmtR(w.avoidR)})${w.lostW ? `, gives up ${plural(w.lostW, 'winner')} (${fmtR(w.lostR)})` : ', gives up no winners'}`;

/** Review → Yearly: from "is the data complete?" to a plan for next year. Backtests are left out. */
export function YearReview({ trades: repo }: { trades: TradeRepository }) {
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  useEffect(() => void repo.list().then(setAll), [repo]);
  const [year, setYear] = useState(() => reviewYear(todayIso()));
  const [state, setState] = useState<YearState>(() => yearStates()[year] ?? { picked: [] });
  useEffect(() => setState(yearStates()[year] ?? { picked: [] }), [year]);
  const save = (s: YearState) => (setState(s), saveYearState(year, s));
  const [step, setStep] = useState(0);
  const [setup, setSetup] = useState<string | null>(null);
  const lessons = useContext(LessonsContext);

  const yearTrades = useMemo(() => inYear(all ?? [], year), [all, year]);
  const taken = useMemo(() => yearTrades.filter(isTaken), [yearTrades]);
  const missed = useMemo(() => yearTrades.filter(isMissed), [yearTrades]);
  const gaps = useMemo(() => dataGaps(yearTrades), [yearTrades]);
  const setups = useMemo(() => setupsOf(taken), [taken]);
  const reports = useMemo(() => setups.map((s) => setupReport(taken, s)), [taken, setups]);
  const works = useMemo(() => setups.map((s) => working(taken, s)), [taken, setups]);
  const risk = useMemo(() => riskReport(taken), [taken]);
  const flipped = useMemo(() => state.flipped ?? [], [state.flipped]);
  const missedRep = useMemo(() => missedReport(missed, taken, flipped), [missed, taken, flipped]);
  const years = useMemo(() => [...new Set((all ?? []).map((t) => Number(t.trade_date.slice(0, 4))))].filter((y) => y <= reviewYear(todayIso())).sort((a, b) => b - a), [all]);
  if (!all) return null;

  const covT = coverage(yearTrades, gaps, 'taken');
  const covM = coverage(yearTrades, gaps, 'missed');
  const rules: WhatIf[] = [...risk.rules, ...works.flatMap((w) => w.rules), ...reports.flatMap((r) => r.whatIfs), ...missedRep.whatIfs];
  const picked = rules.filter((w) => state.picked.includes(w.id));
  const toggle = (id: string) => save({ ...state, picked: state.picked.includes(id) ? state.picked.filter((x) => x !== id) : [...state.picked, id] });
  const netYear = taken.reduce((a, t) => a + t.result_r, 0);
  const bridge = plan(picked, taken, missed);
  const cur = setup && setups.includes(setup) ? setup : setups[0];
  const rep = reports.find((r) => r.setup === cur);
  const work = works.find((w) => w.setup === cur);
  const next = year + 1;

  const keepList = [...reports].filter((r) => r.net > 0).sort((a, b) => b.net - a.net).slice(0, 3).map((r) => {
    const best = works.find((w) => w.setup === r.setup)?.winTags[0];
    return `${r.setup}: ${fmtR(r.net)} from ${plural(r.n, 'trade')}${best ? `, best with ${best.tag} (${fmtR(best.perTrade)} a trade vs ${fmtR(best.without)} without)` : ''}`;
  });
  const stopList = picked.filter((w) => w.kind === 'pre' || w.kind === 'after');
  const startList = picked.filter((w) => w.kind === 'lean' || w.kind === 'take');

  const saveRules = () => {
    const fresh = picked.filter((w) => !state.saved?.includes(w.id));
    if (lessons)
      for (const w of fresh)
        saveLesson({ title: w.text, stage: 'Rule', setup: w.setup === 'All' ? null : w.setup, rule: null, link: null, from: `${year} year review`, notes: `Testing in ${next}. In ${year}: ${how(w)}, ${fmtR(w.net)} (${w.held ? 'held in both halves of the year' : 'only in one half of the year'}). Measured on the trades it came from, so expect less.` }, null, lessons);
    const byId = new Map([...taken, ...missed].map((t) => [t.id, t.result_r]));
    const avg = (ids: string[]) => (ids.length ? Math.round((ids.reduce((x, id) => x + (byId.get(id) ?? 0), 0) / ids.length) * 100) / 100 : 0);
    const saved = picked.map((w) => ({ id: w.id, text: w.text, setup: w.setup, kind: w.kind, base: avg(w.ids) }));
    save({ ...state, saved: picked.map((w) => w.id), rules: saved });
  };

  const savePdf = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    const li = (xs: string[]) => xs.map((x) => `<li>${esc(x)}</li>`).join('') || '<li class="m">Nothing picked</li>';
    w.document.write(`<!doctype html><meta charset="utf-8"><title>${year} year review</title><style>body{font:14px/1.5 -apple-system,system-ui,sans-serif;max-width:720px;margin:40px auto;color:#1d1d1f}h1{font-size:28px;margin:0 0 4px}h2{font-size:17px;margin:24px 0 6px}td{padding:4px 8px;border-bottom:1px solid #e5e5ea}.m{color:#6e6e73}</style>
<h1>${year} year review</h1><p class="m">${taken.length} taken trades · ${fmtR(netYear)} · max drawdown ${fmtR(-risk.maxDrawdown)} · data ${pct(covT.pct)} complete (missed ${pct(covM.pct)})</p>
<h2>Keep</h2><ul>${li(keepList)}</ul><h2>Stop</h2><ul>${li(stopList.map((x) => `${x.text} (${fmtR(x.net)})`))}</ul><h2>Start</h2><ul>${li(startList.map((x) => `${x.text} (${fmtR(x.net)})`))}</ul>
<h2>${year} with these rules</h2><table><tr><td>${year} as traded</td><td>${fmtR(bridge.base)}</td></tr>${bridge.steps.map((s) => `<tr><td>${esc(s.label)}</td><td>${fmtR(s.delta)}</td></tr>`).join('')}<tr><td><b>With the rules</b></td><td><b>${fmtR(bridge.end)}</b></td></tr></table>
<h2>Setups</h2><table>${[...reports].sort((a, b) => b.net - a.net).map((r) => `<tr><td>${esc(r.setup)}</td><td>${r.n} trades</td><td>won ${fmtR(r.won)}</td><td>lost ${fmtR(r.lost)}</td><td><b>${fmtR(r.net)}</b></td></tr>`).join('')}</table>
<p class="m">Rules are measured on the same trades they came from, so they will look better than they turn out. Treat them as tests for ${next}.</p>`);
    w.document.close();
    setTimeout(() => w.print(), 200);
  };

  const STEPS = ['Check the data', 'Year at a glance', 'Risk & behaviour', 'What’s working', 'Setups', 'Missed trades', `${next} plan`, 'Report'];
  const steps = STEPS.map((label, i) => ({ label, done: i < step || !!state.done }));
  const WhatIfRow = ({ w }: { w: WhatIf }) => (
    <label className="year-wi">
      <input type="checkbox" checked={state.picked.includes(w.id)} onChange={() => toggle(w.id)} />
      <span>
        <b>{w.text}</b>
        <span className="small muted">
          <span className={`year-chip year-chip--${w.kind}`}>{KIND[w.kind]}</span> {how(w)}
        </span>
        <span className="small muted">
          {w.n} of {w.of} trades · {fmtR(w.net / w.n)} a trade ·{' '}
          <span className={w.held ? 'num-gain' : 'year-warn'}>{w.held ? 'held in both halves of the year' : 'only in one half of the year'}</span>
        </span>
      </span>
      <b className={`year-wi__net ${tone(w.net)}`}>{fmtR(w.net)}</b>
    </label>
  );
  const WhatIfs = ({ list, none }: { list: WhatIf[]; none: string }) => (
    <section className="panel year-panel">
      <h3>What if?</h3>
      <p className="small muted">Tick the ones worth testing in {next}. Each needs at least 8 trades (and 10% of the trades it's judged on); ones that worked in both halves of the year come first.</p>
      {list.length ? list.map((w) => <WhatIfRow key={w.id} w={w} />) : <p className="muted">{none}</p>}
    </section>
  );
  const Pills = () => (
    <div className="pill-row">
      {setups.map((s) => (
        <button key={s} type="button" className={`pill ${s === cur ? 'is-active' : ''}`} onClick={() => setSetup(s)}>{s}</button>
      ))}
    </div>
  );

  const months = byMonth(taken);
  const quarters = byQuarter(taken);
  const maxM = Math.max(1, ...months.map((m) => Math.abs(m.r)));
  const flags = changes(taken, missed);
  const bars = [{ label: `${year} as traded`, v: bridge.base, kind: 'base' }, ...bridge.steps.map((s) => ({ label: s.label, v: s.delta, kind: 'step' })), { label: 'With the rules', v: bridge.end, kind: 'end' }];
  const maxB = Math.max(1, ...bars.map((b) => Math.abs(b.v)));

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
                  {yearStates()[y]?.done ? ' ✓' : ''}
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
          <section className="panel year-panel">
            <h3>Risk &amp; behaviour</h3>
            <p className="section-sub">How rough the ride was, how much rested on a few trades, and the habits that cost R whatever the setup.</p>
            <div className="year-kpis">
              <div><span className="small muted">Max drawdown</span><b className="num-loss">{fmtR(-risk.maxDrawdown)}</b></div>
              <div><span className="small muted">Longest losing run</span><b>{plural(risk.longestLosing, 'trade')}</b></div>
              <div><span className="small muted">Top 5 trades</span><b className={tone(risk.top5)}>{fmtR(risk.top5)}</b><span className="small muted">{risk.top5Share !== null ? `${pct(risk.top5Share)} of the year's net` : 'the year lost overall'}</span></div>
              <div><span className="small muted">Day after a {fmtR(BAD_DAY)} day</span><b className={tone(risk.afterBadDay.r)}>{per(risk.afterBadDay)}</b><span className="small muted">a trade · other days {per(risk.otherDays)}</span></div>
            </div>
            {risk.top5Share !== null && risk.top5Share > 0.5 && <p className="year-flag">More than half the year came from 5 trades. Check a skip rule doesn't remove one of them before you tick it.</p>}
          </section>
          <div className="year-two">
            <section className="panel year-panel"><h3>Tilt and overtrading</h3><SliceTable rows={[risk.afterBadDay, risk.otherDays, risk.busyDays, risk.quietDays]} head="Days" thin={(x) => x.n < 5} /></section>
            <section className="panel year-panel"><h3>Day of the week</h3><SliceTable rows={risk.weekdays} head="Day" thin={(x) => x.n < 5} /></section>
            <section className="panel year-panel"><h3>Psychology before the trade</h3><SliceTable rows={risk.psychology} head="Tag" thin={(x) => x.n < 5} /></section>
            <section className="panel year-panel"><h3>By risk</h3><SliceTable rows={risk.risk} head="Risk" fmt={(l) => String(fmtRisk(Number(l)))} thin={(x) => x.n < 5} /></section>
          </div>
          <WhatIfs list={risk.rules} none="No habit rule had enough trades behind it and added R." />
        </>
      )}

      {step === 3 && (
        <>
          <section className="panel year-panel">
            <h3>What’s working</h3>
            <p className="section-sub">The conditions your best trades shared, so you can take more of them and size them properly. Quality first: did your best-graded trades pay?</p>
            <SliceTable rows={quality(taken)} head="All taken trades" thin={(x) => x.n < 5} />
          </section>
          <Pills />
          {work ? (
            <>
              <div className="year-two">
                <section className="panel year-panel">
                  <h3>{work.setup}: conditions on the winners</h3>
                  <p className="small muted">{plural(work.n, 'trade')}, {fmtR(work.perTrade)} a trade overall. Positive and additional tags that did better than the trades without them.</p>
                  {work.winTags.length ? (
                    <div className="table-wrap">
                      <table className="year-table">
                        <thead><tr><th>Tag</th><th className="num">Trades</th><th className="num">With</th><th className="num">Without</th><th className="num">vs losers</th></tr></thead>
                        <tbody>
                          {work.winTags.map((x) => (
                            <tr key={x.tag}>
                              <td>{x.tag}</td>
                              <td className="num">{x.n}</td>
                              <td className={`num ${tone(x.perTrade)}`}>{fmtR(x.perTrade)}</td>
                              <td className={`num ${tone(x.without)}`}>{fmtR(x.without)}</td>
                              <td className="num">{x.lift === null ? 'winners only' : `${x.lift.toFixed(1)}×`}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="muted">No tag stood out yet: tag more trades in step 1.</p>}
                </section>
                <section className="panel year-panel">
                  <h3>Confluence and quality</h3>
                  <SliceTable rows={work.confluence} head="Positive tags" thin={(x) => x.n < 5} />
                  <SliceTable rows={work.quality} head="Quality" thin={(x) => x.n < 5} />
                </section>
              </div>
              <WhatIfs list={work.rules} none={`No size-up or "only take when" rule for ${work.setup} had enough trades behind it.`} />
            </>
          ) : <p className="muted">No taken trades in {year}.</p>}
        </>
      )}

      {step === 4 && (
        <>
          <Pills />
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
                              <td><span className={`year-chip year-chip--${x.kind}`}>{x.kind === 'pre' ? 'pre-trade' : 'after entry'}</span> {x.tag}</td>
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
              <WhatIfs list={rep.whatIfs} none="No skip or cut rule had enough trades behind it and added R." />
              <p className="small muted">Skip rules only use tags you could see before entering. Cut-early rules count a loser as cut at {fmtR(CUT_AT)}, and cut winners that had the same tag to 0R.</p>
            </>
          ) : <p className="muted">No taken trades in {year}.</p>}
        </>
      )}

      {step === 5 && (
        <>
          <section className="panel year-panel">
            <h3>Missed trades</h3>
            <p className="section-sub">{missedRep.n} missed trades. Taken perfectly, the winners would have made <b className="num-gain">{fmtR(missedRep.left)}</b> (net {fmtR(missedRep.net)}). Counting only reasons in your control, with a worse entry and fewer wins than logged: <b className={tone(missedRep.realistic)}>{fmtR(missedRep.realistic)}</b>. Never added to your real totals.</p>
            <div className="year-kpis">
              <div><span className="small muted">In your control</span><b className={tone(missedRep.yours.r)}>{fmtR(missedRep.yours.r)}</b><span className="small muted">{plural(missedRep.yours.n, 'trade')}</span></div>
              <div><span className="small muted">Not in your control</span><b className={tone(missedRep.notYours.r)}>{fmtR(missedRep.notYours.r)}</b><span className="small muted">{plural(missedRep.notYours.n, 'trade')}: fix with a schedule or alerts</span></div>
            </div>
          </section>
          <div className="year-two">
            <section className="panel year-panel">
              <h3>Why you missed them</h3>
              {missedRep.reasons.length ? (
                <div className="table-wrap">
                  <table className="year-table">
                    <thead><tr><th>Reason</th><th className="num">Trades</th><th className="num">Net R</th><th>In your control?</th></tr></thead>
                    <tbody>
                      {missedRep.reasons.map((r) => (
                        <tr key={r.label}>
                          <td>{r.label}</td>
                          <td className="num">{r.n}</td>
                          <td className={`num ${tone(r.r)}`}>{fmtR(r.r)}</td>
                          <td>
                            <button className={`btn btn--sm ${r.yours ? '' : 'btn--ghost'}`} onClick={() => save({ ...state, flipped: flipped.includes(r.label) ? flipped.filter((x) => x !== r.label) : [...flipped, r.label] })}>
                              {r.yours ? 'Yes' : 'No'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="muted">Nothing recorded.</p>}
            </section>
            <section className="panel year-panel">
              <h3>By setup</h3>
              {missedRep.setups.length ? (
                <div className="table-wrap">
                  <table className="year-table">
                    <thead><tr><th>Setup</th><th className="num">Trades</th><th className="num">Win rate</th><th className="num">Taken win</th><th className="num">Counted at</th></tr></thead>
                    <tbody>
                      {missedRep.setups.map((s) => (
                        <tr key={s.label}>
                          <td>{s.label}{s.bias && <span className="year-chip year-chip--after" title="Missed trades win far more often than taken ones: only the winners may be getting logged."> logging bias?</span>}</td>
                          <td className="num">{s.n}</td>
                          <td className="num">{pct(s.winRate)}</td>
                          <td className="num">{pct(s.takenWin)}</td>
                          <td className="num">{Math.round(s.haircut * 100)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="muted">Nothing recorded.</p>}
            </section>
          </div>
          <WhatIfs list={missedRep.whatIfs} none="No take rule from missed trades in your control had enough trades behind it." />
        </>
      )}

      {step === 6 && (
        <>
          <section className="panel year-panel">
            <h3>{year} with your rules</h3>
            <p className="section-sub">Every ticked rule applied to {year} at once, each trade counted once. This is the gap {next} is trying to close.</p>
            <div className="year-bridge">
              {bars.map((b) => (
                <div key={b.label} className={`year-bridge__row is-${b.kind}`}>
                  <span>{b.label}</span>
                  <i style={{ width: `${(Math.abs(b.v) / maxB) * 100}%` }} className={b.kind === 'step' ? (b.v < 0 ? 'is-loss' : 'is-gain') : ''} />
                  <b className={tone(b.v)}>{fmtR(b.v)}</b>
                </div>
              ))}
            </div>
          </section>
          <div className="year-three">
            <section className="panel year-panel">
              <h3 className="num-gain">Keep</h3>
              {keepList.length ? <ul className="year-report">{keepList.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="muted">No setup made money yet.</p>}
            </section>
            <section className="panel year-panel">
              <h3 className="num-loss">Stop</h3>
              {stopList.length ? <ul className="year-report">{stopList.map((w) => <li key={w.id}>{w.text} <span className={tone(w.net)}>{fmtR(w.net)}</span></li>)}</ul> : <p className="muted">Tick skip or cut rules in Risk, Setups.</p>}
            </section>
            <section className="panel year-panel">
              <h3 className="year-start">Start</h3>
              {startList.length ? <ul className="year-report">{startList.map((w) => <li key={w.id}>{w.text} <span className={tone(w.net)}>{fmtR(w.net)}</span></li>)}</ul> : <p className="muted">Tick size-up or take rules in What’s working, Missed trades.</p>}
            </section>
          </div>
          <section className="panel year-panel">
            <p className="small muted">Saving puts each rule in Knowledge marked “testing in {next}”, as a checklist in Log trade (tick any rule a trade broke) and in a scorecard on each Quarterly review. Rules are measured on the trades they came from, so expect less in {next}.</p>
            <div><button className="btn btn--primary btn--sm" disabled={!picked.length} onClick={saveRules}>
              {picked.length && picked.every((w) => state.saved?.includes(w.id)) && state.rules?.length === picked.length ? `Saved ${plural(picked.length, 'rule')}` : `Save ${plural(picked.length, 'rule')} for ${next}`}
            </button></div>
          </section>
        </>
      )}

      {step === 7 && (
        <section className="panel year-panel">
          <h3>{year}: {fmtR(netYear)} from {plural(taken.length, 'trade')}</h3>
          <p className="section-sub">With your rules: <b className={tone(bridge.end)}>{fmtR(bridge.end)}</b>. Max drawdown {fmtR(-risk.maxDrawdown)}.</p>
          {([['Keep', keepList], ['Stop', stopList.map((w) => `${w.text} (${fmtR(w.net)})`)], ['Start', startList.map((w) => `${w.text} (${fmtR(w.net)})`)]] as const).map(([h, xs]) => (
            <div key={h}>
              <h4 className="year-sub">{h}</h4>
              <ul className="year-report">{xs.length ? xs.map((x) => <li key={x}>{x}</li>) : <li className="muted">Nothing picked</li>}</ul>
            </div>
          ))}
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

function SliceTable({ rows, head, thin, fmt }: { rows: Slice[]; head: string; thin: (s: Slice) => boolean; fmt?: (label: string) => string }) {
  if (!rows.length) return <p className="muted">Nothing recorded.</p>;
  return (
    <div className="table-wrap">
      <table className="year-table">
        <thead><tr><th>{head}</th><th className="num">Trades</th><th className="num">Win rate</th><th className="num">Net R</th><th className="num">Per trade</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={thin(r) ? 'is-thin' : ''}>
              <td>{fmt ? fmt(r.label) : r.label}</td>
              <td className="num">{r.n}</td>
              <td className="num">{pct(r.winRate)}</td>
              <td className={`num ${tone(r.r)}`}>{fmtR(r.r)}</td>
              <td className="num">{per(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Quarterly review: how each saved year-review rule is going, from the rules ticked as broken in Log trade. */
export function RuleScorecard({ trades }: { trades: StandardTrade[] }) {
  const saved = yearRules();
  if (!saved) return null;
  const broke = (t: StandardTrade, text: string) => Array.isArray(t.optional.rules_broken) && (t.optional.rules_broken as string[]).includes(text);
  return (
    <section className="panel year-panel">
      <h3>Your {saved.year + 1} rules</h3>
      <p className="small muted">From the {saved.year} year review. Broken = ticked in Log trade. Aim for none broken, and for the trades that follow the rules to beat {saved.year}.</p>
      <div className="table-wrap">
        <table className="year-table">
          <thead><tr><th>Rule</th><th className="num">Broken</th><th className="num">R when broken</th><th className="num">Followed, per trade</th><th className="num">{saved.year} on its trades</th></tr></thead>
          <tbody>
            {saved.rules.map((r) => {
              const scope = rulesForTrades(trades, r.setup);
              const b = scope.filter((t) => broke(t, r.text)), f = scope.filter((t) => !broke(t, r.text));
              const sumR = (ts: StandardTrade[]) => ts.reduce((a, t) => a + t.result_r, 0);
              return (
                <tr key={r.id}>
                  <td><span className={`year-chip year-chip--${r.kind}`}>{KIND[r.kind]}</span> {r.text}</td>
                  <td className={`num ${b.length ? 'num-loss' : 'num-gain'}`}>{b.length}</td>
                  <td className={`num ${tone(sumR(b))}`}>{b.length ? fmtR(sumR(b)) : '–'}</td>
                  <td className={`num ${tone(sumR(f))}`}>{f.length ? fmtR(sumR(f) / f.length) : '–'}</td>
                  <td className="num">{fmtR(r.base)} a trade</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
const rulesForTrades = (ts: StandardTrade[], setup: string) => ts.filter((t) => setup === 'All' || t.setup === setup);
