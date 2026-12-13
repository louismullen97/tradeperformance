import { EmotionInsights, FeelingsByType } from '../moments/EmotionInsights';
import type { LocalStorageRows } from '../../domain/centre/playbook';
import type { Moment } from '../../domain/moments/moments';
import { useEffect, useMemo, useState } from 'react';
import { MIN_TAG_SAMPLE } from '../../domain/analytics/analytics';
import { distinctValues, getDimension } from '../../domain/analytics/dimensions';
import { tagGroups } from '../../domain/tags/tags';
import { goodStates, psychologyBreakdown, psychologyTagsOf, stateBy, wonAnyway, type PsychologyRow } from '../../domain/analytics/psychology';
import { FilterSelect } from '../../ui/FilterSelect';
import type { TradeRepository } from '../../domain/trades/repository';
import { takenOnly } from '../../domain/trades/status';
import type { StandardTrade } from '../../domain/trades/types';
import { PsychologyTabs } from './PsychologyTabs';
import { InsightsPanel } from './InsightsPanel';
import type { FlowEntry, FlowRepository } from '../../domain/flow/flow';
import { fmtR, fmtWinRate, Icon, signTone, Stat } from '../../ui/primitives';

const setupDim = getDimension('setup');
const tfDim = getDimension('timeframe');
/** Setup tags (technical, behaviour, custom…) to filter by: everything but psychology itself. */
const setupTags = (t: StandardTrade) => tagGroups([t]).filter((g) => g.kind !== 'psychology' && g.kind !== 'rating').flatMap((g) => g.values(t));

function CountBar({ value, max, kind, suffix = '' }: { value: number; max: number; kind: 'gain' | 'loss' | 'missed'; suffix?: string }) {
  return (
    <div className="count-bar">
      <span className="count-bar__track" aria-hidden="true">
        {value > 0 && <span className={`count-bar__fill count-bar__fill--${kind}`} style={{ width: `${(value / max) * 100}%` }} />}
      </span>
      <span className="num">
        {value}
        {suffix}
      </span>
    </div>
  );
}

/** The tag table opens on the most common tags; the rest are one tap away. */
const TAG_ROWS = 8;

export function PsychologyPage({ trades: repo, flow: flowRepo, moments: momentRepo }: { trades: TradeRepository; flow?: FlowRepository; moments?: LocalStorageRows<Moment> }) {
  const [moments, setMoments] = useState<Moment[]>([]);
  useEffect(() => void momentRepo?.list().then(setMoments), [momentRepo]);
  const [everything, setAll] = useState<StandardTrade[] | null>(null);
  const [setup, setSetup] = useState('');
  const [tf, setTf] = useState('');
  const [allTags, setAllTags] = useState(false);
  const [tag, setTag] = useState('');
  const [by, setBy] = useState<'setup' | 'timeframe'>('setup');
  const all = useMemo(
    () => everything?.filter((t) => (!setup || setupDim.values(t).includes(setup)) && (!tf || tfDim.values(t).includes(tf)) && (!tag || setupTags(t).includes(tag))) ?? null,
    [everything, setup, tf, tag],
  );
  // Good states are the calm tags among all your trades, so filtering doesn't change what counts as a clear head.
  const good = useMemo(() => goodStates(everything ?? []), [everything]);
  const byRows = useMemo(() => stateBy(all ?? [], (t) => (by === 'setup' ? setupDim : tfDim).values(t)[0] ?? '', good), [all, by, good]);
  const tagOptions = useMemo(() => [...new Set((everything ?? []).flatMap(setupTags))].sort((a, b) => a.localeCompare(b)), [everything]);
  const [flow, setFlow] = useState<FlowEntry[]>([]);
  useEffect(() => void repo.list().then(setAll), [repo]);
  useEffect(() => void flowRepo?.list().then(setFlow), [flowRepo]);

  const taken = useMemo(() => takenOnly(all ?? []), [all]);
  const rows = useMemo(() => psychologyBreakdown(all ?? []), [all]);
  const won = useMemo(() => wonAnyway(all ?? []), [all]);

  if (!all || !everything) return null;
  const tagged = taken.filter((t) => psychologyTagsOf(t).length > 0);
  const max = Math.max(1, ...rows.flatMap((r) => [r.wins, r.losses, r.missed]));
  const reliable = rows.filter((r) => !r.lowSample && r.taken > 0);
  const pool = reliable.length ? reliable : rows.filter((r) => r.taken > 0);
  const best = pool.length ? pool.reduce((a, r) => ((r.avgR ?? -Infinity) > (a.avgR ?? -Infinity) ? r : a)) : null;
  const worst = pool.length ? pool.reduce((a, r) => ((r.avgR ?? Infinity) < (a.avgR ?? Infinity) ? r : a)) : null;
  const missedMost = rows.filter((r) => r.missed > 0).sort((a, b) => b.missed - a.missed)[0] ?? null;
  const frequent = rows[0] ?? null;

  return (
    <div className="page">
      <PsychologyTabs active="overview" description="How your state of mind relates to winners, losers and the trades you didn't take." />

      <div className="filter-bar">
        <div className="filters">
          <FilterSelect label="Setup" value={setup} options={distinctValues(everything, setupDim)} onChange={setSetup} />
          <FilterSelect label="Timeframe" value={tf} options={distinctValues(everything, tfDim)} onChange={setTf} />
          <FilterSelect label="Tag" value={tag} options={tagOptions} onChange={setTag} />
        </div>
      </div>

      {/* Headline figures first, then the written insights, then feelings, then the detail tables. */}
      {rows.length > 0 && (
        <div className="metrics metrics--5 metrics--words">
          <Stat label="Tagged trades" value={tagged.length} foot={`${Math.round((tagged.length / Math.max(taken.length, 1)) * 100)}% of taken trades`} />
          <Stat label="Most frequent" value={frequent?.tag ?? '—'} foot={frequent ? `${frequent.taken + frequent.missed} trades` : undefined} />
          <Stat label="Best state" value={best?.tag ?? '—'} tone={best && (best.avgR ?? 0) > 0 ? 'positive' : undefined} foot={best ? `${fmtR(best.avgR)} avg · ${fmtWinRate(best.winRate)} win` : undefined} />
          <Stat label="Costliest state" value={worst?.tag ?? '—'} tone={worst && (worst.avgR ?? 0) < 0 ? 'negative' : undefined} foot={worst ? `${fmtR(worst.avgR)} avg · ${fmtWinRate(worst.winRate)} win` : undefined} />
          <Stat label="Behind most missed trades" value={missedMost?.tag ?? '—'} foot={missedMost ? `${missedMost.missed} missed · ${Math.round(missedMost.missedShare * 100)}% of its trades` : 'No tagged missed trades'} />
        </div>
      )}
      <InsightsPanel trades={taken} flow={flow} />
      {moments.length > 0 && (
        <div className="psych-pair">
          <EmotionInsights moments={moments} />
          <FeelingsByType moments={moments} />
        </div>
      )}

      {rows.length === 0 ? (
        <div className="empty-state panel">
          <span className="empty-state__icon">
            <Icon name="layers" size={20} />
          </span>
          <h2 className="section-title">No psychology tags yet</h2>
          <p className="muted">
            Add a <strong>Psychology</strong> multi-select to your Notion journal (e.g. Felt calm, Fear of losing, FOMO), tag your trades — including missed ones — and re-import.
          </p>
          <a className="btn btn--primary" href="#/settings">
            Re-import <Icon name="arrowRight" />
          </a>
        </div>
      ) : (
        <>

          {byRows.length > 0 && (
            <section className="panel">
              <header className="panel__head">
                <div>
                  <h2 className="section-title">Where your head is clearest</h2>
                  <p className="section-sub">
                    Share of taken trades where every feeling was a calm one ({[...good].join(', ') || 'none tagged yet'}), and what clear and poor states were worth.
                  </p>
                </div>
                <div className="segmented" role="radiogroup" aria-label="Group by">
                  {(['setup', 'timeframe'] as const).map((b) => (
                    <button key={b} role="radio" aria-checked={by === b} className={by === b ? 'is-active' : ''} onClick={() => setBy(b)}>
                      By {b}
                    </button>
                  ))}
                </div>
              </header>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{by === 'setup' ? 'Setup' : 'Timeframe'}</th>
                      <th className="num">Trades</th>
                      <th className="bar-col">Clear head</th>
                      <th className="num">Avg R clear</th>
                      <th className="num">Avg R poor</th>
                      <th>Most common poor state</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byRows.map((r) => (
                      <tr key={r.key} className={r.trades < MIN_TAG_SAMPLE ? 'is-low' : ''}>
                        <td className="strong">{r.key}</td>
                        <td className="num">{r.trades}</td>
                        <td className="bar-col">
                          <CountBar value={Math.round(r.goodShare * 100)} max={100} kind="gain" suffix="%" />
                        </td>
                        <td className={`num ${signTone(r.goodR)}`}>{r.goodR === null ? '—' : fmtR(r.goodR)}</td>
                        <td className={`num ${signTone(r.poorR)}`}>{r.poorR === null ? '—' : fmtR(r.poorR)}</td>
                        <td>{r.commonPoor ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {won.length > 0 && (
            <section className="panel">
              <header className="panel__head">
                <div>
                  <h2 className="section-title">Won anyway: luck or edge?</h2>
                  <p className="section-sub">Caution feelings whose taken trades still averaged above 0R. Small samples can win by luck, so check these trades before you trust the feeling.</p>
                </div>
              </header>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Feeling</th>
                      <th className="num">Trades</th>
                      <th className="num">Win rate</th>
                      <th className="bar-col">Avg R</th>
                    </tr>
                  </thead>
                  <tbody>
                    {won.map((r) => (
                      <tr key={r.tag} className={r.lowSample ? 'is-low' : ''}>
                        <td className="strong">{r.tag}</td>
                        <td className="num">{r.taken}</td>
                        <td className="num">{fmtWinRate(r.winRate)}</td>
                        <td className="bar-col">
                          <CountBar value={Number((r.avgR ?? 0).toFixed(2))} max={won[0].avgR ?? 1} kind="gain" suffix="R" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="panel">
            <header className="panel__head">
              <div>
                <h2 className="section-title">Outcomes by psychology tag</h2>
                <p className="section-sub">Winning, losing and missed trades carrying each tag.</p>
              </div>
            </header>
            <div className="legend legend--panel">
              <span>
                <i className="legend__key legend__key--gain" /> Winners
              </span>
              <span>
                <i className="legend__key legend__key--loss" /> Losers
              </span>
              <span>
                <i className="legend__key legend__key--missed" /> Missed
              </span>
            </div>
            <div className="table-wrap">
              <table className="table psych-table">
                <thead>
                  <tr>
                    <th>Tag</th>
                    <th className="bar-col">Winners</th>
                    <th className="bar-col">Losers</th>
                    <th className="bar-col">Missed</th>
                    <th className="num">Win rate</th>
                    <th className="num">Avg R</th>
                  </tr>
                </thead>
                <tbody>
                  {(allTags ? rows : rows.slice(0, TAG_ROWS)).map((r: PsychologyRow) => (
                    <tr key={r.tag} className={r.lowSample ? 'is-low' : ''}>
                      <td>
                        <span className="strong">{r.tag}</span>
                        {r.lowSample && (
                          <span className="low-sample" title={`Fewer than ${MIN_TAG_SAMPLE} trades — treat as anecdotal`}>
                            Low sample
                          </span>
                        )}
                      </td>
                      <td className="bar-col">
                        <CountBar value={r.wins} max={max} kind="gain" />
                      </td>
                      <td className="bar-col">
                        <CountBar value={r.losses} max={max} kind="loss" />
                      </td>
                      <td className="bar-col">
                        <CountBar value={r.missed} max={max} kind="missed" />
                      </td>
                      <td className="num">{fmtWinRate(r.winRate)}</td>
                      <td className={`num ${signTone(r.avgR)}`}>{fmtR(r.avgR)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > TAG_ROWS && (
              <button className="link small show-more" onClick={() => setAllTags(!allTags)}>
                {allTags ? 'Show fewer' : `Show all ${rows.length} tags`}
              </button>
            )}
          </section>

        </>
      )}
    </div>
  );
}
