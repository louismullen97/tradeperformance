import { Fragment, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { LessonsContext } from '../lab/saveLesson';
import { PageWindow } from '../../ui/PageWindow';
import { useTradeEditing } from '../review/useTradeEditing';
import type { TradeSync } from '../../domain/trades/writeback';
import type { DataSourceConnector } from '../../domain/source/types';
import { ChartExport } from '../../ui/ChartExport';
import { breakdown, dailyEquity, performance } from '../../domain/analytics/analytics';
import { getDimension } from '../../domain/analytics/dimensions';
import type { TradeRepository } from '../../domain/trades/repository';
import { missedOnly, takenOnly } from '../../domain/trades/status';
import { missedGaps } from '../../domain/review/year';
import { outcomeOf } from '../../domain/trades/summary';
import type { StandardTrade } from '../../domain/trades/types';
import { LineChart } from '../../ui/charts/LineChart';
import { PageHeader } from '../../ui/PageHeader';
import { fmtDate, fmtPct, fmtR, Icon, signTone, Stat } from '../../ui/primitives';
import { BreakdownTable } from '../performance/BreakdownTable';
import { detailFields, JOURNAL_TABS, TradeDetail } from '../journal/JournalPage';
import { TradeFilters } from '../journal/TradeFilters';
import { filterTrades, journalLink, parseJournalQuery, type JournalQuery } from '../../domain/journal/journalQuery';

const REAL_COLOR = 'var(--series-1)';
const POTENTIAL_COLOR = 'var(--series-2)';

export function MissedTradesPage({ trades: repo, sync, connector, live }: { trades: TradeRepository; sync: TradeSync; connector: DataSourceConnector; live: boolean }) {
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  // A missed trade opens in the same window as a taken one: notes, photos, fields and tags.
  const [openId, setOpenId] = useState<string | null>(null);
  const editing = useTradeEditing(all, setAll, { sync, connector, live });
  const lab = useContext(LessonsContext);
  const chartRef = useRef<HTMLDivElement>(null);
  const [groupBy, setGroupBy] = useState<'missed_reason' | 'setup'>('missed_reason');
  useEffect(() => void repo.list().then(setAll), [repo]);
  // Same filters as taken trades, kept in the address so a filtered view can be shared.
  const [filters, setFiltersState] = useState<JournalQuery>(() => parseJournalQuery(location.hash));
  const setFilters = (f: JournalQuery) => {
    setFiltersState(f);
    history.replaceState(null, '', journalLink(f, '#/missed'));
  };
  const allMissed = useMemo(() => missedOnly(all ?? []), [all]);
  // Filters apply to both sides, so real vs potential compares like with like.
  const taken = useMemo(() => filterTrades(takenOnly(all ?? []), { ...filters, review: undefined, dims: { ...filters.dims, missed_reason: '' } }), [all, filters]);
  const missed = useMemo(() => filterTrades(allMissed, filters), [allMissed, filters]);
  const real = useMemo(() => performance(taken), [taken]);
  const potential = useMemo(() => performance([...taken, ...missed]), [taken, missed]);
  const missedWins = missed.filter((t) => outcomeOf(t) === 'win');
  const missedLosses = missed.filter((t) => outcomeOf(t) === 'loss');
  const leftOnTable = missedWins.reduce((a, t) => a + t.result_r, 0);
  const avoided = -missedLosses.reduce((a, t) => a + t.result_r, 0);
  const hasReason = missed.some((t) => typeof t.optional.missed_reason === 'string');
  const dim = getDimension(hasReason ? groupBy : 'setup');
  const rows = useMemo(() => breakdown(missed, dim), [missed, dim]);

  const series = useMemo(
    () => [
      { key: 'real', label: 'Real equity (trades taken)', color: REAL_COLOR, points: dailyEquity(taken).map((p) => ({ date: p.date, value: p.r })) },
      { key: 'potential', label: 'Potential equity (incl. missed)', color: POTENTIAL_COLOR, points: dailyEquity([...taken, ...missed]).map((p) => ({ date: p.date, value: p.r })) },
    ],
    [taken, missed],
  );

  if (!all) return null;

  return (
    <div className="page">
      <PageHeader title="Journal" description="Missed trades: valid setups you didn't take, and what they would have done." tabs={JOURNAL_TABS} activeTab="missed" />

      {allMissed.length > 0 && (
        <section className="panel">
          {/* Same frame as the Taken journal's filter bar. */}
          <header className="panel__head panel__head--wrap">
            <TradeFilters trades={allMissed} filters={filters} onChange={setFilters} review={false} reason />
            <span className="panel__aside muted">
              {missed.length} of {allMissed.length}
            </span>
          </header>
        </section>
      )}

      {allMissed.length === 0 ? (
        <div className="panel empty-state">
          <span className="empty-state__icon">
            <Icon name="search" size={20} />
          </span>
          <h2 className="step-title">No missed trades logged yet</h2>
          <p className="step-sub">
            Log missed trades in the same Notion journal: set <strong>Trade Status</strong> to <strong>Missed</strong>, add the <strong>Missed Reason</strong>, and fill in Risk and Result as
            the trade would have played out. Then re-import — missed trades stay out of your journal and performance stats and appear only here.
          </p>
          <a className="btn btn--primary" href="#/settings">
            Re-import <Icon name="arrowRight" />
          </a>
        </div>
      ) : (
        <>
          <div className="metrics metrics--5">
            <Stat label="Missed trades" value={missed.length} foot={`${missedWins.length} would-be wins · ${missedLosses.length} losses`} />
            <Stat label="Left on the table" value={fmtR(leftOnTable)} tone={leftOnTable > 0 ? 'positive' : undefined} foot="R from missed winners" />
            <Stat label="Losses avoided" value={fmtR(avoided)} foot="R from missed losers" />
            <Stat label="Real net R" value={fmtR(real.netR)} tone={real.netR >= 0 ? 'positive' : 'negative'} foot={`${real.count} trades taken`} />
            <Stat
              label="Potential net R"
              value={fmtR(potential.netR)}
              tone={potential.netR >= 0 ? 'positive' : 'negative'}
              foot={`${fmtR(potential.netR - real.netR)} vs real`}
            />
          </div>

          <section className="panel">
            <header className="panel__head">
              <h3 className="section-title">Real vs potential equity · cumulative R</h3>
              <ChartExport target={chartRef} title="Real vs potential equity · cumulative R" subtitle={`Real ${fmtR(real.netR)} · with missed trades ${fmtR(potential.netR)}`} />
            </header>
            <div className="panel__body" ref={chartRef}>
              <LineChart
                series={series}
                format={(v) => (v === 0 ? '0' : `${v > 0 ? '+' : ''}${Number(v.toFixed(2))}R`)}
                ariaLabel={`Real equity ${fmtR(real.netR)} versus potential equity including missed trades ${fmtR(potential.netR)}`}
              />
            </div>
          </section>

          <section className="panel">
            <header className="panel__head panel__head--wrap">
              <h3 className="section-title">Missed trades by</h3>
              {hasReason && (
                <div className="tabs" role="tablist">
                  <button role="tab" aria-selected={groupBy === 'missed_reason'} className={`tab ${groupBy === 'missed_reason' ? 'is-active' : ''}`} onClick={() => setGroupBy('missed_reason')}>
                    Reason
                  </button>
                  <button role="tab" aria-selected={groupBy === 'setup'} className={`tab ${groupBy === 'setup' ? 'is-active' : ''}`} onClick={() => setGroupBy('setup')}>
                    Setup
                  </button>
                </div>
              )}
            </header>
            <BreakdownTable rows={rows} label={dim.label} />
            <p className="panel__note muted">
              <Icon name="info" size={12} /> Figures are what the missed trades would have made. A positive Net R means the misses cost you; negative means skipping them helped.
            </p>
          </section>

          <section className="panel">
            <header className="panel__head">
              <h3 className="section-title">Missed trades · {missed.length}</h3>
              {lab?.log && (
                <button className="btn btn--sm btn--ghost" onClick={() => lab.log!({ trade_status: 'missed' })}>
                  <Icon name="plus" size={14} /> Add missed trade
                </button>
              )}
            </header>
            <div className="table-wrap">
              <table className="preview-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Pair</th>
                    <th>Setup</th>
                    <th>Reason</th>
                    <th className="num">Would have made</th>
                    <th className="num">P/L %</th>
                    <th aria-label="Open" />
                  </tr>
                </thead>
                <tbody>
                  {[...missed]
                    .sort((a, b) => b.trade_date.localeCompare(a.trade_date))
                    .map((t) => (
                      <Fragment key={t.id}>
                        <tr className="is-clickable" onClick={() => setOpenId(t.id)}>
                          <td>{fmtDate(t.trade_date)}</td>
                          <td className="strong">
                            {(() => {
                              const need = missedGaps(t);
                              const label = need.length ? `Needs ${need.join(', ')}` : 'Fully reviewed';
                              return <span role="img" className={`review-dot ${need.length ? '' : 'review-dot--reviewed'}`} title={label} aria-label={label} />;
                            })()}
                            {t.currency_pair}
                          </td>
                          <td>{t.setup}</td>
                          <td>{typeof t.optional.missed_reason === 'string' ? t.optional.missed_reason : <span className="muted">—</span>}</td>
                          <td className={`num ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</td>
                          <td className={`num ${signTone(t.profit_loss_percentage)}`}>{fmtPct(t.profit_loss_percentage)}</td>
                          <td onClick={(e) => e.stopPropagation()}>
                            <button className="icon-btn" aria-label={`Open ${t.currency_pair} missed trade`} title="Open: notes, photos and tags" onClick={() => setOpenId(t.id)}>
                              <Icon name="file" size={14} />
                            </button>
                            {t.source.recordUrl && (
                              <a className="icon-btn" href={t.source.recordUrl} target="_blank" rel="noreferrer" aria-label="Open in Notion">
                                <Icon name="external" size={14} />
                              </a>
                            )}
                          </td>
                        </tr>
                      </Fragment>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      {(() => {
        const t = all.find((x) => x.id === openId);
        return t ? (
          <PageWindow open title={`${t.currency_pair} · ${t.setup} · ${fmtDate(t.trade_date)} · missed`} onClose={() => setOpenId(null)}>
            <div className="moment-page trade-page">
              <TradeDetail t={t} live={live} sync={sync} editing={editing} trades={all} reload={() => void repo.list().then(setAll)} fields={detailFields(all)} />
            </div>
          </PageWindow>
        ) : null;
      })()}
    </div>
  );
}
