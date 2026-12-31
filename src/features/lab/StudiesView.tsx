import { useMemo, useState } from 'react';
import { filterTrades, journalLink } from '../../domain/journal/journalQuery';
import { averageR, balance, companions, loadStudies, newStudy, saveStudies, tally, type Study } from '../../domain/studies/studies';
import { badTagsOf, goodTagsOf } from '../../domain/tags/tags';
import { isTaken, tradeStatus } from '../../domain/trades/status';
import type { StandardTrade } from '../../domain/trades/types';
import { fmtR } from '../../ui/primitives';
import { TradeFilters } from '../journal/TradeFilters';
import { TradeImages } from '../journal/TradeImages';

const STATUS = { taken: 'Taken', missed: 'Missed', backtest: 'Tested', open: 'Open' } as const;
const tone = (r: number) => (r > 0 ? 'num-gain' : r < 0 ? 'num-loss' : '');
const MIN_N = 3;
const BEST_RATING = 3.5;
const BEST_MAX = 10;
// shortcut: the contact sheet shows the first 30 of each side (each card loads its photos); page it if studies get bigger.
const SHEET_MAX = 30;

/** Lab → Studies: one saved question each ("why does this tag lose on this setup?"), worked through in five steps. */
export function StudiesView({ trades, live, onRule }: { trades: StandardTrade[]; live: boolean; onRule: (s: Study, setup: string | null) => void }) {
  const [list, setList] = useState(loadStudies);
  const [openId, setOpenId] = useState<string | null>(null);
  const put = (s: Study | null, removeId?: string) => {
    const next = removeId ? list.filter((x) => x.id !== removeId) : list.some((x) => x.id === s!.id) ? list.map((x) => (x.id === s!.id ? s! : x)) : [s!, ...list];
    setList(next);
    saveStudies(next);
  };
  const open = list.find((s) => s.id === openId);
  if (open) return <StudyPage key={open.id} study={open} trades={trades} live={live} onChange={(s) => put({ ...s, updated: new Date().toISOString() })} onBack={() => setOpenId(null)} onDelete={() => (put(null, open.id), setOpenId(null))} onRule={onRule} />;
  return (
    <section className="panel studies">
      <header className="studies__head">
        <div>
          <h2 className="section-title">Studies</h2>
          <p className="section-sub">Pick a setup and a tag that keeps losing, compare its losers with its winners, and turn what you see into a rule.</p>
        </div>
        <button className="btn btn--primary btn--sm" onClick={() => { const s = newStudy(); put(s); setOpenId(s.id); }}>
          + New study
        </button>
      </header>
      {list.length ? (
        <ul className="studies__list">
          {list.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => setOpenId(s.id)}>
                <b>{s.title}</b>
                <span className="small muted">{filterTrades(trades.filter(isTaken), s.filters).length} trades · {s.observations.length} observations</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="small muted">No studies yet. Start one from a tag you want to understand, e.g. Insurance Entry with Chance of developing.</p>
      )}
    </section>
  );
}

function StudyPage({ study: s, trades, live, onChange, onBack, onDelete, onRule }: { study: Study; trades: StandardTrade[]; live: boolean; onChange: (s: Study) => void; onBack: () => void; onDelete: () => void; onRule: (s: Study, setup: string | null) => void }) {
  const taken = useMemo(() => trades.filter(isTaken), [trades]);
  // Outcome is never a filter here: a study always compares both sides.
  const shown = useMemo(() => filterTrades(taken, { ...s.filters, outcome: undefined }), [taken, s.filters]);
  const base = useMemo(() => filterTrades(taken, { ...s.filters, outcome: undefined, tag: undefined }), [taken, s.filters]);
  const rows = useMemo(() => companions(shown), [shown]);
  const bal = useMemo(() => balance(shown), [shown]);
  const losers = shown.filter((t) => t.result_r < 0).sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  const tagged = shown.filter((t) => t.result_r > 0).sort((a, b) => a.trade_date.localeCompare(b.trade_date));
  // The other column: winners carrying the same tag, or the setup done well (rated 3.5+, without the tag) to see what a good one looks like.
  const [vs, setVs] = useState<'tagged' | 'best'>('best');
  const best = useMemo(() => {
    const ids = new Set(shown.map((t) => t.id));
    // Taken, missed and tested trades all count here: a bigger pool of good examples.
    return filterTrades(trades, { ...s.filters, outcome: undefined, tag: undefined })
      .filter((t) => !ids.has(t.id) && Number(t.optional.execution_rating) >= BEST_RATING)
      .sort((a, b) => Number(b.optional.execution_rating) - Number(a.optional.execution_rating) || b.result_r - a.result_r)
      .slice(0, BEST_MAX);
  }, [trades, s.filters, shown]);
  const winners = vs === 'best' ? best : tagged;
  const [hi, setHi] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const set = (p: Partial<Study>) => onChange({ ...s, ...p });
  const tick = (oid: string, tid: string) => set({ observations: s.observations.map((o) => (o.id !== oid ? o : { ...o, on: o.on.includes(tid) ? o.on.filter((x) => x !== tid) : [...o.on, tid] })) });
  const r = averageR(shown);
  const baseR = averageR(base);
  const highlights = rows.filter((x) => !x.good && x.n >= 2).slice(0, 6);
  const setup = s.filters.dims.setup && !s.filters.dims.setup.includes('|') ? s.filters.dims.setup : null;

  const card = (t: StandardTrade) => (
    <div key={t.id} className="study-shot">
      <TradeImages trade={t} live={live} />
      <div className="study-shot__meta">
        <a href={journalLink({ trade: t.id })}>
          <b>{t.currency_pair}</b> <span className="muted">· {t.trade_date}{tradeStatus(t) !== 'taken' && ` · ${STATUS[tradeStatus(t)]}`}</span>
        </a>
        <b className={tone(t.result_r)}>{fmtR(t.result_r)}</b>
      </div>
      <div className="study-shot__tags">
        {[...badTagsOf(t).map((g) => [g, false] as const), ...goodTagsOf(t).map((g) => [g, true] as const)].map(([g, good]) => (
          <span key={g} className={`study-tag ${g === hi ? 'is-hit' : good ? 'is-good' : ''}`}>{g}</span>
        ))}
      </div>
      {s.observations.length > 0 && (
        <div className="study-shot__obs">
          {s.observations.map((o) => (
            <label key={o.id}>
              <input type="checkbox" checked={o.on.includes(t.id)} onChange={() => tick(o.id, t.id)} /> {o.text}
            </label>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div className="study">
      <div className="study__top">
        <button className="link small" onClick={onBack}>‹ All studies</button>
        <input className="input study__title" value={s.title} aria-label="Study question" onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div className="study__grid">
        <div className="study__main">
          <section className="panel">
            <h2 className="section-title">1 · The question</h2>
            <p className="section-sub">Same filters as the Journal. Outcome isn't one: you always see losers and winners.</p>
            <TradeFilters trades={taken} filters={s.filters} onChange={(f) => set({ filters: f })} review={false} outcome={false} />
            <p className="study__summary">
              <b>{shown.length} trades</b> · {losers.length} losses, {tagged.length} wins · average <b className={tone(r)}>{fmtR(r)}</b>
              {s.filters.tag && base.length > shown.length && (
                <> · without the tag filter {fmtR(baseR)} ({base.length}), so it costs about <b>{fmtR(baseR - r)}</b> a trade</>
              )}
            </p>
          </section>

          <section className="panel">
            <h2 className="section-title">2 · What travels with it</h2>
            <p className="section-sub">Average R of these trades with and without each other tag. Under {MIN_N} trades is greyed: too few to trust.</p>
            {rows.length ? (
              <div className="table-wrap">
                <table className="study-table">
                  <thead>
                    <tr><th>Also tagged</th><th className="num">Trades</th><th className="num">Won</th><th className="num">With</th><th className="num">Without</th></tr>
                  </thead>
                  <tbody>
                    {rows.map((x) => (
                      <tr key={x.tag} className={x.n < MIN_N ? 'is-thin' : ''}>
                        <td><span className={`study-tag ${x.good ? 'is-good' : 'is-bad'}`}>{x.good ? '+' : '−'}</span> {x.tag}</td>
                        <td className="num">{x.n}</td>
                        <td className="num">{x.wins}/{x.n}</td>
                        <td className={`num ${x.n < MIN_N ? '' : tone(x.withR)}`}>{fmtR(x.withR)}</td>
                        <td className="num muted">{fmtR(x.withoutR)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">Pick a setup and a tag above to see what comes with it.</p>
            )}
            {bal.strong.n > 0 && bal.rest.n > 0 && (
              <p className="small">
                Confluence: with 2+ positives these averaged <b className={tone(bal.strong.r)}>{fmtR(bal.strong.r)}</b> ({bal.strong.n}); with fewer, <b className={tone(bal.rest.r)}>{fmtR(bal.rest.r)}</b> ({bal.rest.n}).
              </p>
            )}
          </section>

          <section className="panel">
            <h2 className="section-title">3 · Contact sheet</h2>
            <p className="section-sub">Losers beside a comparison. Tick what you see on each chart; the tally counts it.</p>
            <div className="pill-row">
              <span className="small muted">Compare with:</span>
              <span className="segmented segmented--pills" role="radiogroup" aria-label="Compare with">
                <button type="button" role="radio" aria-checked={vs === 'best'} className={vs === 'best' ? 'is-active' : ''} onClick={() => setVs('best')}>
                  {setup ?? 'Setup'} done well ({BEST_RATING}+)
                </button>
                <button type="button" role="radio" aria-checked={vs === 'tagged'} className={vs === 'tagged' ? 'is-active' : ''} onClick={() => setVs('tagged')}>
                  Winners with the tag
                </button>
              </span>
            </div>
            {highlights.length > 0 && (
              <div className="pill-row">
                <span className="small muted">Highlight:</span>
                {highlights.map((x) => (
                  <button key={x.tag} type="button" className={`pill ${hi === x.tag ? 'is-active' : ''}`} aria-pressed={hi === x.tag} onClick={() => setHi(hi === x.tag ? null : x.tag)}>
                    {x.tag}
                  </button>
                ))}
              </div>
            )}
            <div className="study-sheet">
              {([['Losers', losers], [vs === 'best' ? `Top ${BEST_MAX} rated ${BEST_RATING}+ (taken, missed, tested), without the tag` : 'Winners with the tag', winners]] as const).map(([label, ts]) => (
                <div key={label}>
                  <h3 className="study-sheet__head">
                    {label} <span className="muted">{ts.length} · {fmtR(averageR(ts))}</span>
                  </h3>
                  {ts.slice(0, SHEET_MAX).map(card)}
                  {ts.length > SHEET_MAX && <p className="small muted">{ts.length - SHEET_MAX} more: narrow the filters to see them.</p>}
                </div>
              ))}
            </div>
          </section>

          <section className="panel">
            <h2 className="section-title">5 · Write the rule</h2>
            <label className="small muted" htmlFor="study-def">Definition (e.g. what is a weak 2nd bottom?)</label>
            <textarea id="study-def" className="input study__text" value={s.definition} onChange={(e) => set({ definition: e.target.value })} />
            <label className="small muted" htmlFor="study-rule">Rule</label>
            <textarea id="study-rule" className="input study__text" value={s.rule} placeholder="e.g. Skip when Chance of developing comes with a weak 2nd bottom, unless 3+ positives." onChange={(e) => set({ rule: e.target.value })} />
            <div className="study__actions">
              <button className="btn btn--primary btn--sm" disabled={!s.rule.trim()} onClick={() => onRule(s, setup)}>Save as a Rule in Knowledge</button>
              <button className="btn btn--ghost btn--sm" onClick={onDelete}>Delete study</button>
            </div>
          </section>
        </div>

        <aside className="panel study__side">
          <h2 className="section-title">4 · Notes & tally</h2>
          <textarea className="input study__text" aria-label="Notes" placeholder="What you notice as you flip through." value={s.notes} onChange={(e) => set({ notes: e.target.value })} />
          {s.observations.map((o) => {
            const x = tally(o, losers, winners);
            return (
              <div key={o.id} className="study-tally">
                <div className="study-tally__head">
                  <b>{o.text}</b>
                  <button type="button" className="icon-btn" aria-label={`Remove ${o.text}`} onClick={() => set({ observations: s.observations.filter((y) => y.id !== o.id) })}>×</button>
                </div>
                <div className="study-tally__nums">
                  <span className="num-loss">Losers {x.l}/{losers.length}</span>
                  <span className="num-gain">{vs === 'best' ? 'Best' : 'Winners'} {x.w}/{winners.length}</span>
                </div>
                <div className="study-tally__bar" aria-hidden="true">
                  <i style={{ width: `${x.lp * 50}%` }} />
                  <i style={{ width: `${x.wp * 50}%` }} />
                </div>
                <span className={`small ${x.verdict === 'separates' ? 'num-loss' : 'muted'}`}>{x.verdict === 'separates' ? 'Separates losers' : x.verdict === 'none' ? 'No difference' : 'Leaning'}</span>
              </div>
            );
          })}
          <form
            className="study__add"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim()) set({ observations: [...s.observations, { id: crypto.randomUUID(), text: draft.trim().slice(0, 80), on: [] }] });
              setDraft('');
            }}
          >
            <input className="input" value={draft} placeholder="Add an observation" aria-label="New observation" onChange={(e) => setDraft(e.target.value)} />
            <button className="btn btn--sm">Add</button>
          </form>
          <p className="small muted">Observations stay in this study, not your journal tags.</p>
        </aside>
      </div>
    </div>
  );
}
