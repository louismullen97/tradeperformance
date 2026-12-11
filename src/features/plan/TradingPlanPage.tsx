import { useEffect, useMemo, useState } from 'react';
import { onPlan, planTagRefs, setupKey, STATUS_LABEL, STATUSES, strategySetups, strategyTrades, suggestedTags, tagResults, type SetupInfo } from '../../domain/analytics/strategy';
import type { PlaybookEntry, PlaybookRepository } from '../../domain/centre/playbook';
import { plainError } from '../../domain/plainError';
import type { TradeRepository } from '../../domain/trades/repository';
import { tradeStatus, type TradeStatus } from '../../domain/trades/status';
import { summarise, type TradeSummary } from '../../domain/trades/summary';
import type { StandardTrade } from '../../domain/trades/types';
import type { TradeSync } from '../../domain/trades/writeback';
import { journalLink } from '../../domain/journal/journalQuery';
import { PageWindow } from '../../ui/PageWindow';
import { PhotoNotes } from '../../ui/PhotoNotes';
import { fmtDate, fmtR, fmtWinRate, Icon, signTone, Spinner } from '../../ui/primitives';
import { TradeImages } from '../journal/TradeImages';
import { toShot, type Shot } from '../moments/MomentDialog';
import { PerformanceTabs } from '../performance/PerformanceTabs';
import { savePlan } from './savePlan';

const MIN_TAGS = 3;
const MAX_TAGS = 5;
const isExample = (t: StandardTrade) => t.optional.trading_plan === 'Yes';
const entryFor = (book: PlaybookEntry[], key: string) => book.find((e) => setupKey(e.setup) === key) ?? null;

function Summary({ label, s }: { label: string; s: TradeSummary }) {
  return (
    <div className="tplan__vs">
      <span className="label">{label}</span>
      <span className={`tplan__vs-num ${signTone(s.avgR ?? 0)}`}>{s.count ? fmtR(s.avgR ?? 0) : '—'}</span>
      <span className="small muted">
        {s.count} trades · {fmtWinRate(s.winRate)} win
      </span>
    </div>
  );
}

function PlanCard({ entry, trades, live, onEdit }: { entry: PlaybookEntry; trades: StandardTrade[]; live: boolean; onEdit: () => void }) {
  const refs = planTagRefs(trades, entry.planTags ?? []);
  const results = tagResults(trades);
  const on = trades.filter((t) => onPlan(t, refs));
  const off = trades.filter((t) => !onPlan(t, refs));
  const by = (s: TradeStatus) => on.filter((t) => tradeStatus(t) === s).length;
  const examples = trades.filter(isExample).sort((a, b) => b.trade_date.localeCompare(a.trade_date));
  return (
    <section className="panel tplan">
      <header className="panel__head">
        <div>
          <h2 className="section-title">{entry.setup}</h2>
          <p className="section-sub">
            Look for {refs.length > 1 ? `2 or more of these ${refs.length} tags` : 'this tag'} before you take it. On plan: {STATUSES.map((s) => `${by(s)} ${STATUS_LABEL[s].toLowerCase()}`).join(' · ')}.
          </p>
        </div>
        <div className="tplan__tools">
          {entry.source.recordUrl && (
            <a className="link small" href={entry.source.recordUrl} target="_blank" rel="noreferrer">
              Notion <Icon name="external" size={12} />
            </a>
          )}
          <button className="btn btn--sm btn--pill" onClick={onEdit}>
            Edit
          </button>
        </div>
      </header>
      <div className="tplan__body">
        <div className="tplan__compare">
          <Summary label="On plan" s={summarise(on)} />
          <Summary label="Fewer plan tags" s={summarise(off)} />
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Plan tag</th>
                <th className="num">Trades</th>
                <th className="num">Win rate</th>
                <th className="num">Expectancy</th>
              </tr>
            </thead>
            <tbody>
              {(entry.planTags ?? []).map((tag) => {
                const r = results.find((x) => x.tag === tag);
                return (
                  <tr key={tag}>
                    <td className="strong">{tag}</td>
                    <td className="num">{r?.stats.count ?? 0}</td>
                    <td className="num">{r ? fmtWinRate(r.stats.winRate) : '—'}</td>
                    <td className={`num ${signTone(r?.stats.avgR ?? 0)}`}>{r ? fmtR(r.stats.avgR ?? 0) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {entry.entryRules && <p className="tplan__rules">{entry.entryRules}</p>}
      {live && entry.source.kind === 'notion' && entry.source.datasetId !== 'local' && (
        <div className="tplan__photos">
          <TradeImages trade={{ id: entry.id, source: entry.source, optional: {}, currency_pair: '', setup: entry.setup }} live />
        </div>
      )}
      <div className="tplan__examples">
        <h3 className="label">
          Examples <span className="muted">· trades ticked “Trading plan” in the Journal</span>
        </h3>
        {examples.length ? (
          <div className="tplan__grid">
            {examples.map((t) => (
              <article key={t.id} className="tplan__example">
                <TradeImages trade={t} live={live} />
                <div className="tplan__example-meta">
                  <span className="strong">{t.currency_pair}</span>
                  <span className="small muted">
                    {fmtDate(t.trade_date)} · {STATUS_LABEL[tradeStatus(t) as TradeStatus] ?? 'Live'}
                  </span>
                  <span className={`small ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="small muted">
            None yet. Open a great {entry.setup} trade in the <a className="link" href={journalLink({ dims: { setup: entry.setup } })}>Journal</a> and tick “Trading plan”.
          </p>
        )}
      </div>
    </section>
  );
}

function PlanWindow({
  setups,
  all,
  book,
  start,
  onClose,
  onSave,
  live,
}: {
  setups: SetupInfo[];
  all: StandardTrade[];
  book: PlaybookEntry[];
  start: { key: string; tags?: string[] };
  onClose: () => void;
  onSave: (draft: { setup: string; planTags: string[]; entryRules: string | null }, existing: PlaybookEntry | null, shots: Shot[]) => Promise<void>;
  live: boolean;
}) {
  const [key, setKey] = useState(start.key);
  const setup = setups.find((s) => s.key === key) ?? setups[0];
  const trades = useMemo(() => strategyTrades(all, { setup: setup.key, statuses: STATUSES, year: null }), [all, setup.key]);
  const existing = entryFor(book, setup.key);
  // Tags picked on Setups come first, topped up with the best-paying ones to make a plan of at least 3.
  const initialTags = () =>
    existing?.planTags?.length && !(key === start.key && start.tags?.length)
      ? existing.planTags
      : [...new Set([...(key === start.key ? (start.tags ?? []) : []), ...suggestedTags(trades, MIN_TAGS).map((r) => r.tag)])].slice(0, Math.max(MIN_TAGS, key === start.key ? (start.tags?.length ?? 0) : 0)).slice(0, MAX_TAGS);
  const [tags, setTags] = useState<string[]>(initialTags);
  const [rules, setRules] = useState(existing?.entryRules ?? '');
  const [shots, setShots] = useState<Shot[]>([]);
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const sending = state.kind === 'sending';
  useEffect(() => {
    setTags(initialTags());
    setRules(entryFor(book, key)?.entryRules ?? '');
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = tagResults(trades).slice(0, 14);
  const toggle = (tag: string) => setTags((t) => (t.includes(tag) ? t.filter((x) => x !== tag) : t.length < MAX_TAGS ? [...t, tag] : t));
  const addFiles = async (files: Iterable<File>) => {
    try {
      const added = await Promise.all([...files].filter((f) => f.type.startsWith('image/')).map((f) => toShot(f, 'plan')));
      setShots((s) => [...s, ...added].slice(0, 6));
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't add that screenshot.") });
    }
  };
  const save = async () => {
    setState({ kind: 'sending' });
    try {
      await onSave({ setup: existing?.setup ?? setup.label, planTags: tags, entryRules: rules.trim() || null }, existing, shots);
      onClose();
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't save the plan.") });
    }
  };

  return (
    <PageWindow open title={existing?.planTags?.length ? `Edit ${setup.label} plan` : 'New trading plan'} status={sending ? 'Saving…' : state.kind === 'error' ? 'Not saved' : undefined} onClose={onClose}>
      <div className="moment-page" onPaste={(e) => void addFiles(e.clipboardData.files)}>
        <div className="moment-page__tags">
          <span className="moment-page__group" role="radiogroup" aria-label="Setup">
            {setups.map((s) => (
              <button key={s.key} type="button" role="radio" aria-checked={s.key === setup.key} className={`tag-toggle tag-toggle--neutral ${s.key === setup.key ? 'is-active' : ''}`} onClick={() => setKey(s.key)} disabled={sending}>
                {s.label}
              </button>
            ))}
          </span>
        </div>
        <article className="moment-page__sheet">
          <h2 className="moment-page__title">{setup.label}</h2>
          <p className="small muted">
            Pick the {MIN_TAGS}–{MAX_TAGS} tags to look for in your next {setup.label}. Numbers pool live, missed and backtested trades across years ({trades.length} trades).
          </p>
          <div className="tplan__options" role="group" aria-label="Plan tags">
            {options.map((r) => {
              const on = tags.includes(r.tag);
              return (
                <button key={r.groupKey + r.tag} type="button" aria-pressed={on} className={`tplan__option ${on ? 'is-on' : ''}`} onClick={() => toggle(r.tag)} disabled={sending || (!on && tags.length >= MAX_TAGS)}>
                  <span className="strong">{r.tag}</span>
                  <span className="small muted">
                    {r.stats.count} trades · {fmtWinRate(r.stats.winRate)} · <span className={signTone(r.stats.avgR ?? 0)}>{fmtR(r.stats.avgR ?? 0)}</span>
                  </span>
                </button>
              );
            })}
            {!options.length && <p className="small muted">No tag is on 3 or more {setup.label} trades yet.</p>}
          </div>
          <h3>Rules &amp; notes</h3>
          <textarea className="moment-page__text" rows={4} aria-label="Rules and notes" placeholder="What has to be true before you take it…" value={rules} onChange={(e) => setRules(e.target.value)} disabled={sending} />
          <h3>Photos</h3>
          <PhotoNotes shots={shots} onChange={setShots} onFiles={(f) => void addFiles(f)} disabled={sending} />
          {!live && shots.length > 0 && <span className="small muted">Demo data: screenshots aren't kept.</span>}
          {state.kind === 'error' && (
            <p className="notice notice--error" role="alert">
              <Icon name="alert" size={14} /> {state.message}
            </p>
          )}
        </article>
        <footer className="moment-page__foot">
          <span className="small muted">
            {tags.length < MIN_TAGS ? `Pick ${MIN_TAGS - tags.length} more tag${MIN_TAGS - tags.length > 1 ? 's' : ''} to save` : `${tags.length} of ${MAX_TAGS} tags`}
          </span>
          <button className="btn btn--primary btn--sm" onClick={() => void save()} disabled={sending || tags.length < MIN_TAGS}>
            {sending ? (
              <>
                <Spinner /> Saving…
              </>
            ) : (
              'Save plan'
            )}
          </button>
        </footer>
      </div>
    </PageWindow>
  );
}

/** Trading plan: per setup, the 3–5 tags to look for, saved to the Notion Playbook, with example trades ticked in the Journal. */
export function TradingPlanPage({ trades: repo, playbook, sync, live, setup }: { trades: TradeRepository; playbook: PlaybookRepository; sync: TradeSync; live: boolean; setup?: string }) {
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  const [book, setBook] = useState<PlaybookEntry[]>([]);
  const query = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const [editing, setEditing] = useState<{ key: string; tags?: string[] } | null>(setup ? { key: setup, tags: query.get('tags')?.split('|').filter(Boolean) } : null);
  useEffect(() => void repo.list().then(setAll), [repo]);
  useEffect(() => void playbook.list().then(setBook), [playbook]);
  const setups = useMemo(() => strategySetups(all ?? []), [all]);
  if (!all) return null;

  const plans = book.filter((e) => e.planTags?.length);
  const close = () => {
    setEditing(null);
    if (location.hash !== '#/plan') history.replaceState(null, '', '#/plan');
  };
  const onSave = async (draft: Parameters<typeof savePlan>[0], existing: PlaybookEntry | null, shots: Shot[]) => {
    await savePlan(draft, existing, { repo: playbook, sync, live }, shots.map(({ preview: _p, ...img }) => img));
    setBook([...(await playbook.list())]);
  };

  return (
    <div className="page">
      <PerformanceTabs
        active="plan"
        description="The few tags that make each setup worth taking, judged on every live, missed and backtested trade. Saved to your Playbook in Notion."
        actions={
          setups.length > 0 && (
            <button className="btn btn--sm btn--pill" onClick={() => setEditing({ key: setups.find((s) => !entryFor(plans, s.key))?.key ?? setups[0].key })}>
              + New plan
            </button>
          )
        }
      />
      {plans.length === 0 && (
        <section className="panel">
          <p className="panel__body muted">
            {setups.length
              ? 'No trading plan yet. Press + New plan, pick a setup and the 3–5 tags to look for in your next trade. Tick “Trading plan” on your best trades in the Journal to collect examples here.'
              : 'Give your trades a Setup Type in Notion and sync. Then build a plan for each setup here.'}
          </p>
        </section>
      )}
      {plans.map((e) => (
        <PlanCard key={e.id} entry={e} trades={strategyTrades(all, { setup: setupKey(e.setup), statuses: STATUSES, year: null })} live={live} onEdit={() => setEditing({ key: setupKey(e.setup) })} />
      ))}
      {editing && setups.length > 0 && <PlanWindow setups={setups} all={all} book={book} start={editing} onClose={close} onSave={onSave} live={live} />}
    </div>
  );
}
