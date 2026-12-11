import { useEffect, useMemo, useRef, useState } from 'react';
import { pulse } from '../../ui/motion';
import { isMainRules, MAIN_RULES, mainRuleCandidates, onPlan, planTagRefs, setupKey, STATUSES, STATUS_LABEL, strategySetups, strategyTrades, planOptions, suggestedTags, type SetupInfo, type TagRef } from '../../domain/analytics/strategy';
import { tradeStatus, type TradeStatus } from '../../domain/trades/status';
import type { PlaybookEntry, PlaybookRepository } from '../../domain/centre/playbook';
import { plainError } from '../../domain/plainError';
import type { TradeRepository } from '../../domain/trades/repository';
import { summarise } from '../../domain/trades/summary';
import type { StandardTrade } from '../../domain/trades/types';
import type { TradeSync } from '../../domain/trades/writeback';
import { PageWindow } from '../../ui/PageWindow';
import { PhotoNotes } from '../../ui/PhotoNotes';
import { fmtDate, fmtR, fmtWinRate, Icon, signTone, Spinner } from '../../ui/primitives';
import { TradeImages } from '../journal/TradeImages';
import { toShot, type Shot } from '../moments/MomentDialog';
import { PageHeader } from '../../ui/PageHeader';
import { savePlan } from './savePlan';

const MIN_TAGS = 3;
const MAX_TAGS = 5;
const isExample = (t: StandardTrade) => t.optional.trading_plan === 'Yes';
const entryFor = (book: PlaybookEntry[], key: string) => book.find((e) => setupKey(e.setup) === key) ?? null;

function PlanCard({ entry, trades, main, live, onEdit, onOpen }: { entry: PlaybookEntry; trades: StandardTrade[]; main: TagRef[]; live: boolean; onEdit: () => void; onOpen: (title: string, trades: StandardTrade[]) => void }) {
  // Main rules apply to every setup, so they're shown once above the plans, not per setup.
  const tags = (entry.planTags ?? []).filter((tag) => !main.some((m) => m.tag === tag));
  const refs = planTagRefs(trades, tags);
  const results = planOptions(trades);
  const matching = trades.filter((t) => onPlan(t, refs, main));
  const on = summarise(matching);
  const off = summarise(trades.filter((t) => !onPlan(t, refs, main)));
  const examples = trades.filter(isExample).sort((a, b) => b.trade_date.localeCompare(a.trade_date));
  return (
    <section className="panel tplan">
      <header className="tplan__head">
        <h2 className="tplan__setup">{entry.setup}</h2>
        <span>
          <button className="btn btn--sm btn--pill" onClick={() => onOpen(`${entry.setup} on plan`, matching)}>
            {on.count} trades
          </button>{' '}
          <button className="btn btn--sm btn--pill" onClick={onEdit}>
            Edit
          </button>
        </span>
      </header>
      <ol className="tplan__tags">
        {tags.map((tag) => {
          const r = results.find((x) => x.tag === tag);
          return (
            <li key={tag}>
              <span className="tplan__tag">{tag}</span>
              <span className="small muted">
                {r ? `${fmtWinRate(r.stats.winRate)} win` : '—'}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="tplan__foot small muted">
        With 2+ of these{main.length ? ' and every main rule' : ''}: <span className="strong">{fmtWinRate(on.winRate)} win</span> over {on.count} trades · without: {fmtWinRate(off.winRate)}
      </p>
      {entry.entryRules && <p className="tplan__rules small">{entry.entryRules}</p>}
      {live && entry.source.kind === 'notion' && entry.source.datasetId !== 'local' && (
        <TradeImages trade={{ id: entry.id, source: entry.source, optional: {}, currency_pair: '', setup: entry.setup }} live />
      )}
      {examples.length > 0 && (
        <div className="tplan__examples">
          <span className="label">Examples</span>
          {examples.map((t) => (
            <div key={t.id} className="tplan__example">
              <span className="small">
                {t.currency_pair} · {fmtDate(t.trade_date)} <span className={signTone(t.result_r)}>{fmtR(t.result_r)}</span>
              </span>
              <TradeImages trade={t} live={live} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function PlanWindow({
  setups,
  all,
  book,
  start,
  main,
  onClose,
  onSave,
  live,
}: {
  setups: SetupInfo[];
  main: string[];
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
  // Main rules apply to every setup, so they aren't offered as setup tags.
  const offered = (ts: StandardTrade[]) => planOptions(ts).filter((r) => !main.includes(r.tag));
  const existing = entryFor(book, setup.key);
  // Tags picked on Setups come first, topped up with the best-paying ones to make a plan of at least 3.
  const initialTags = () =>
    existing?.planTags?.length && !(key === start.key && start.tags?.length)
      ? existing.planTags.filter((t) => !main.includes(t))
      : [...new Set([...(key === start.key ? (start.tags ?? []).filter((t) => offered(trades).some((r) => r.tag === t)) : []), ...suggestedTags(trades, MIN_TAGS + main.length).map((r) => r.tag).filter((t) => !main.includes(t))])].slice(0, Math.max(MIN_TAGS, key === start.key ? (start.tags?.length ?? 0) : 0)).slice(0, MAX_TAGS);
  const [tags, setTags] = useState<string[]>(initialTags);
  const [rules, setRules] = useState(existing?.entryRules ?? '');
  const [shots, setShots] = useState<Shot[]>([]);
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const sending = state.kind === 'sending';
  const saveRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setTags(initialTags());
    setRules(entryFor(book, key)?.entryRules ?? '');
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = offered(trades).slice(0, 14);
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
      await pulse(saveRef.current);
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
                    {r.stats.count} trades · {fmtWinRate(r.stats.winRate)} win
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
          <button ref={saveRef} className="btn btn--primary btn--sm" onClick={() => void save()} disabled={sending || tags.length < MIN_TAGS}>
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

/** Every trade a plan matches, with how they did. */
function TradesWindow({ title, trades, onClose }: { title: string; trades: StandardTrade[]; onClose: () => void }) {
  const s = summarise(trades);
  const sorted = [...trades].sort((a, b) => b.trade_date.localeCompare(a.trade_date));
  return (
    <PageWindow open title={title} onClose={onClose}>
      <article className="moment-page__sheet">
        <h2 className="moment-page__title">{title}</h2>
        <p className="small">
          <span className="strong">{s.count} trades</span> · {fmtWinRate(s.winRate)} win · <span className={signTone(s.netR)}>{fmtR(s.netR)}</span> total · {fmtR(s.avgR)} a trade
        </p>
        {sorted.length ? (
          <ul className="tplan__list">
            {sorted.map((t) => (
              <li key={t.id}>
                <span className="small">
                  {fmtDate(t.trade_date)} · {t.currency_pair}
                  {t.setup ? ` · ${t.setup}` : ''} <span className="muted">{STATUS_LABEL[tradeStatus(t) as TradeStatus]}</span>
                </span>
                <span className={`small strong ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="small muted">No trades carry these tags yet.</p>
        )}
      </article>
    </PageWindow>
  );
}

/** Main rules: the non-negotiables for every trade, whatever the setup. Missing one is off plan. */
function MainRules({ pool, entry, candidates, onSave, onOpen }: { pool: StandardTrade[]; entry: PlaybookEntry | null; candidates: string[]; onSave: (tags: string[]) => Promise<void>; onOpen: (title: string, trades: StandardTrade[]) => void }) {
  const rules = entry?.planTags ?? [];
  const [editing, setEditing] = useState<string[] | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const save = async (tags: string[]) => {
    setState({ kind: 'sending' });
    try {
      await onSave(tags);
      setEditing(null);
      setState({ kind: 'idle' });
      void pulse(panelRef.current);
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't save your main rules.") });
    }
  };
  const refs = planTagRefs(pool, rules);
  const results = planOptions(pool);
  const withAll = pool.filter((t) => onPlan(t, [], refs));
  const on = summarise(withAll);
  const off = summarise(pool.filter((t) => !onPlan(t, [], refs)));
  const suggest = candidates.filter((c) => !rules.includes(c));
  const sending = state.kind === 'sending';
  const options = editing ? [...new Set([...editing, ...results.map((r) => r.tag)])].slice(0, 16) : [];
  return (
    <section ref={panelRef} className="panel tplan tplan--main">
      <header className="tplan__head">
        <h2 className="tplan__setup">Main rules</h2>
        <span>
          {rules.length > 0 && (
            <>
              <button className="btn btn--sm btn--pill" onClick={() => onOpen('Trades with every main rule', withAll)}>
                {on.count} trades
              </button>{' '}
            </>
          )}
          <button className="btn btn--sm btn--pill" onClick={() => setEditing(editing ? null : rules)} disabled={sending}>
            {editing ? 'Cancel' : rules.length ? 'Edit' : '+ Add'}
          </button>
        </span>
      </header>
      {!editing && rules.length === 0 && <p className="small muted">Non-negotiables for every trade, whatever the setup, like Positioning. A trade missing one counts as off plan.</p>}
      {!editing && rules.length > 0 && (
        <>
          <ol className="tplan__tags">
            {rules.map((tag) => {
              const r = results.find((x) => x.tag === tag);
              return (
                <li key={tag}>
                  <span className="tplan__tag">{tag}</span>
                  <span className="small muted">{r ? `${fmtWinRate(r.stats.winRate)} win` : '—'}</span>
                </li>
              );
            })}
          </ol>
          <p className="tplan__foot small muted">
            With every main rule: <span className="strong">{fmtWinRate(on.winRate)} win</span> over {on.count} trades · missing one: {fmtWinRate(off.winRate)}
          </p>
        </>
      )}
      {editing && (
        <>
          <div className="tplan__options" role="group" aria-label="Main rules">
            {options.map((tag) => {
              const r = results.find((x) => x.tag === tag);
              const isOn = editing.includes(tag);
              return (
                <button key={tag} type="button" aria-pressed={isOn} className={`tplan__option ${isOn ? 'is-on' : ''}`} onClick={() => setEditing(isOn ? editing.filter((x) => x !== tag) : [...editing, tag])} disabled={sending}>
                  <span className="strong">{tag}</span>
                  <span className="small muted">{r ? `${r.stats.count} trades · ${fmtWinRate(r.stats.winRate)} win` : 'new'}</span>
                </button>
              );
            })}
          </div>
          <button className="btn btn--primary btn--sm" onClick={() => void save(editing)} disabled={sending}>
            {sending ? <><Spinner /> Saving…</> : 'Save main rules'}
          </button>
        </>
      )}
      {!editing &&
        suggest.map((tag) => (
          <p key={tag} className="notice small">
            “{tag}” is on most winning trades in every setup. This looks like a main rule, not a setup rule.{' '}
            <button className="btn btn--xs btn--pill btn--appear" onClick={() => void save([...rules, tag])} disabled={sending}>
              Make it a main rule
            </button>
          </p>
        ))}
      {state.kind === 'error' && (
        <p className="notice notice--error" role="alert">
          <Icon name="alert" size={14} /> {state.message}
        </p>
      )}
    </section>
  );
}

/** Trading plan: per setup, the 3–5 tags to look for, saved to the Notion Playbook, with example trades ticked in the Journal. */
export function TradingPlanPage({ trades: repo, playbook, sync, live, setup }: { trades: TradeRepository; playbook: PlaybookRepository; sync: TradeSync; live: boolean; setup?: string }) {
  const [all, setAll] = useState<StandardTrade[] | null>(null);
  const [book, setBook] = useState<PlaybookEntry[]>([]);
  const query = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const [editing, setEditing] = useState<{ key: string; tags?: string[] } | null>(setup ? { key: setup, tags: query.get('tags')?.split('|').filter(Boolean) } : null);
  const [opened, setOpened] = useState<{ title: string; trades: StandardTrade[] } | null>(null);
  useEffect(() => void repo.list().then(setAll), [repo]);
  useEffect(() => void playbook.list().then(setBook), [playbook]);
  const setups = useMemo(() => strategySetups(all ?? []), [all]);
  const pool = useMemo(() => (all ?? []).filter((t) => STATUSES.includes(tradeStatus(t) as TradeStatus)), [all]);
  const candidates = useMemo(() => mainRuleCandidates(pool), [pool]);
  if (!all) return null;

  const mainEntry = book.find(isMainRules) ?? null;
  const mainTags = mainEntry?.planTags ?? [];
  const mainRefs = planTagRefs(pool, mainTags);
  // One card per setup: if Notion holds two rows for a setup, the one edits go to (entryFor) wins.
  const plans = book.filter((e) => e.planTags?.length && !isMainRules(e) && entryFor(book, setupKey(e.setup)) === e);
  const open = (title: string, trades: StandardTrade[]) => setOpened({ title, trades });
  const close = () => {
    setEditing(null);
    if (location.hash !== '#/plan') history.replaceState(null, '', '#/plan');
  };
  const onSave = async (draft: Parameters<typeof savePlan>[0], existing: PlaybookEntry | null, shots: Shot[]) => {
    await savePlan(draft, existing, { repo: playbook, sync, live }, shots.map(({ preview: _p, ...img }) => img));
    setBook([...(await playbook.list())]);
  };
  const saveMain = (tags: string[]) => onSave({ setup: mainEntry?.setup ?? MAIN_RULES, planTags: tags, entryRules: mainEntry?.entryRules ?? null }, mainEntry, []);

  return (
    <div className="page">
      <PageHeader
        title="Trading plan"
        description="The few tags that make each setup worth taking, judged on every live, missed and backtested trade. Saved to your Playbook in Notion."
        actions={
          setups.length > 0 && (
            <button className="btn btn--sm btn--pill" onClick={() => setEditing({ key: setups.find((s) => !entryFor(plans, s.key))?.key ?? setups[0].key })}>
              + New plan
            </button>
          )
        }
      />
      {setups.length > 0 && <MainRules pool={pool} entry={mainEntry} candidates={candidates} onSave={saveMain} onOpen={open} />}
      {plans.length === 0 && (
        <section className="panel">
          <p className="panel__body muted">
            {setups.length
              ? 'No trading plan yet. Press + New plan, pick a setup and the 3–5 tags to look for in your next trade. Tick “Trading plan” on your best trades in the Journal to collect examples here.'
              : 'Give your trades a Setup Type in Notion and sync. Then build a plan for each setup here.'}
          </p>
        </section>
      )}
      <div className="tplan-grid">
      {plans.map((e) => (
        <PlanCard key={e.id} entry={e} trades={strategyTrades(all, { setup: setupKey(e.setup), statuses: STATUSES, year: null })} main={mainRefs} live={live} onEdit={() => setEditing({ key: setupKey(e.setup) })} onOpen={open} />
      ))}
      </div>
      {editing && setups.length > 0 && <PlanWindow setups={setups} all={all} book={book} start={editing} main={mainTags} onClose={close} onSave={onSave} live={live} />}
      {opened && <TradesWindow title={opened.title} trades={opened.trades} onClose={() => setOpened(null)} />}
    </div>
  );
}
