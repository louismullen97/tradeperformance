import { useEffect, useMemo, useRef, useState } from 'react';
import { strategySetups } from '../../domain/analytics/strategy';
import { uniquePairs } from '../../domain/trades/pair';
import type { StandardTrade } from '../../domain/trades/types';
import {
  addDays,
  blankEntry,
  carryOver,
  compareWeek,
  COMPARE_LABEL,
  dayFor,
  DAYS,
  fromStored,
  GAP_PARTS,
  nextWeek,
  pageToEntries,
  weekNumber,
  weekOf,
  type Bias,
  type Day,
  type Entry,
  type Gap,
  type Weekend,
} from '../../domain/weekend/weekend';
import type { PageStore } from '../../sources/http/pages';
import { LazyPageEditor } from '../../ui/LazyPageEditor';
import { PageWindow } from '../../ui/PageWindow';
import { PairPicker } from '../../ui/PairPicker';
import { ParkIdea } from '../review/QuarterGaps';
import { Icon } from '../../ui/primitives';
import { TagChip } from '../../ui/TagChip';

const BIASES: Bias[] = ['Long', 'Short', 'Neutral'];
const rowId = (week: string) => `weekend:${week}`;
const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const range = (monday: string) => `${fmtDay(monday)} – ${fmtDay(addDays(monday, 6))}`;

function Pills<T extends string>({ label, options, value, onChange }: { label: string; options: T[]; value: T | null; onChange: (v: T | null) => void }) {
  return (
    <div className="weekend-pills" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o} type="button" className={`tag-toggle tag-toggle--neutral ${value === o ? 'is-active' : ''}`} aria-pressed={value === o} onClick={() => onChange(value === o ? null : o)}>
          {o}
        </button>
      ))}
    </div>
  );
}

/** Lab › Weekend: your weeks, each with three pages (Friday, Saturday, Sunday with Mark) ticked as you complete them. */
export function WeekendView({ store, trades, live }: { store: PageStore; trades: StandardTrade[]; live: boolean }) {
  const [, bump] = useState(0);
  useEffect(() => store.subscribe(() => bump((n) => n + 1)), [store]);
  const [open, setOpen] = useState<{ week: string; day: Day } | null>(null);

  const weeks = store
    .all()
    .filter((r) => r.type === 'weekend' && r.id.startsWith('weekend:'))
    .map((r) => fromStored(r.props.weekend, r.day))
    .sort((a, b) => b.weekOf.localeCompare(a.weekOf));
  const create = () => {
    const week = nextWeek(weeks.map((w) => w.weekOf));
    saveWeek(store, fromStored(null, week));
    setOpen({ week, day: dayFor() });
  };

  return (
    <div className="weekend">
      <header className="weekend__head">
        <p className="small muted">Friday's scan, Saturday's forecast, then Mark's on Sunday. Each page is its own; Sunday shows where you and Mark differ.</p>
        <button className="btn btn--primary btn--sm" onClick={create}>
          + New week
        </button>
      </header>
      {weeks.length === 0 && (
        <div className="panel weekend-empty">
          <p>No weeks yet. Start this weekend's forecast.</p>
          <button className="btn btn--primary" onClick={create}>
            Start week {weekNumber(weekOf())}
          </button>
        </div>
      )}
      <ul className="weekend-weeks">
        {weeks.map((w) => (
          <li key={w.weekOf} className="panel weekend-week">
            <button className="weekend-week__name" onClick={() => setOpen({ week: w.weekOf, day: w.weekOf === weekOf() ? dayFor() : 'fri' })}>
              <strong>Week {weekNumber(w.weekOf)}</strong>
              <span className="small muted">{range(w.weekOf)}</span>
            </button>
            <div className="weekend-week__days">
              {DAYS.map((d) => (
                <button key={d.key} className={`weekend-tick ${w.done[d.key] ? 'is-done' : ''}`} onClick={() => setOpen({ week: w.weekOf, day: d.key })} aria-label={`${d.label}${w.done[d.key] ? ' (complete)' : ''}`}>
                  <span className="weekend-tick__box" aria-hidden="true">
                    {w.done[d.key] && <Icon name="check" size={12} />}
                  </span>
                  <span className="small">{d.label.split(' ')[0]}</span>
                  <span className="small muted">{w.sheets[d.key].filter((e) => e.pair).length || ''}</span>
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {open && <WeekWindow key={open.week} store={store} week={open.week} day={open.day} trades={trades} live={live} onDay={(day) => setOpen({ ...open, day })} onClose={() => setOpen(null)} />}
    </div>
  );
}

const saveWeek = (store: PageStore, w: Weekend) => store.save({ id: rowId(w.weekOf), kind: 'body', title: '', type: 'weekend', day: w.weekOf, doc: [], text: '', props: { weekend: w } });

/** One week in a pop-out window: the day's page, with Friday · Saturday · Sunday along the top. */
function WeekWindow({ store, week, day, trades, live, onDay, onClose }: { store: PageStore; week: string; day: Day; trades: StandardTrade[]; live: boolean; onDay: (d: Day) => void; onClose: () => void }) {
  // Always read the stored week fresh: editors call back long after this render.
  const cur = () => fromStored(store.get(rowId(week))?.props.weekend, week);
  const w = cur();
  const change = (fn: (w: Weekend) => Weekend) => saveWeek(store, fn(cur()));
  const setEntries = (d: Day, fn: (l: Entry[]) => Entry[]) => change((x) => ({ ...x, sheets: { ...x.sheets, [d]: fn(x.sheets[d]) } }));
  const pairs = useMemo(() => uniquePairs(trades.map((t) => t.currency_pair)), [trades]);
  const setups = useMemo(() => strategySetups(trades).map((s) => s.label), [trades]);
  const entries = w.sheets[day];
  const last = useRef<string | null>(null);
  const add = () => {
    const e = blankEntry();
    last.current = e.id;
    setEntries(day, (l) => [...l, e]);
  };
  const isSun = day === 'sun';
  // Forecast pages already written in Knowledge this weekend, the one dated this day first.
  const date = addDays(week, day === 'fri' ? -3 : day === 'sat' ? -2 : -1);
  const pagesNear = store
    .list('page')
    .filter((p) => p.day >= addDays(week, -3) && p.day <= addDays(week, -1) && (p.doc as unknown[] | null)?.length)
    .sort((a, b) => Number(b.day === date) - Number(a.day === date))
    .slice(0, 3);
  const label = DAYS.find((d) => d.key === day)!.label;

  return (
    <PageWindow open title={`Week ${weekNumber(week)} · ${range(week)}`} onClose={onClose}>
      <div className="weekend-sheet">
        <div className="segmented weekend-sheet__days" role="tablist" aria-label="Day">
          {DAYS.map((d) => (
            <button key={d.key} role="tab" aria-selected={d.key === day} className={d.key === day ? 'is-active' : ''} onClick={() => onDay(d.key)}>
              {w.done[d.key] && <Icon name="check" size={12} />} {d.label}
            </button>
          ))}
        </div>
        <p className="small muted">
          {day !== 'sun' ? 'Your watchlist for the week ahead: each pair with its direction, setup and notes.' : "Mark's breakdown. Log his pairs as he goes; the comparison with your forecast is at the bottom."}
        </p>

        {!entries.length &&
          pagesNear.map((p) => (
            <button key={p.id} className="btn" onClick={() => setEntries(day, () => pageToEntries((p.doc as unknown[]) ?? []))} title="Copies the page in, split by pair; the page stays in Knowledge">
              Bring in “{p.title || 'Untitled'}” · {fmtDay(p.day)}
            </button>
          ))}

        {day === 'sat' && !entries.length && w.sheets.fri.some((e) => e.pair) && (
          <button className="btn" onClick={() => setEntries('sat', () => carryOver(w.sheets.fri))}>
            Start from Friday's {w.sheets.fri.filter((e) => e.pair).length} pairs
          </button>
        )}

        {entries.map((e) => (
          <EntryBlock
            key={e.id}
            entry={e}
            pairs={pairs}
            setups={setups}
            live={live}
            autoFocus={last.current === e.id}
            onChange={(patch) => setEntries(day, (l) => l.map((x) => (x.id === e.id ? { ...x, ...patch } : x)))}
            onRemove={() => setEntries(day, (l) => l.filter((x) => x.id !== e.id))}
          />
        ))}
        <button className="btn btn--primary btn--sm btn--pill weekend-sheet__add" onClick={add}>
          + Add pair
        </button>

        {isSun && <Compare w={w} onGap={(pair, gap) => change((x) => ({ ...x, gaps: { ...x.gaps, [pair]: gap } }))} />}
        {isSun && <ParkIdea store={store} from={`Week ${weekNumber(week)} · Sunday`} />}

        <footer className="weekend-sheet__foot">
          {w.done[day] ? (
            <>
              <span className="small">
                <Icon name="check" size={12} /> {label.split(' ')[0]} complete
              </span>
              <button className="btn btn--sm btn--ghost" onClick={() => change((x) => ({ ...x, done: { ...x.done, [day]: undefined } }))}>
                Undo
              </button>
            </>
          ) : (
            <button
              className="btn btn--primary"
              onClick={() => {
                change((x) => ({ ...x, done: { ...x.done, [day]: new Date().toISOString() } }));
                const next = DAYS[DAYS.findIndex((d) => d.key === day) + 1];
                if (next) onDay(next.key);
              }}
            >
              Complete {label.split(' ')[0]}
            </button>
          )}
        </footer>
      </div>
    </PageWindow>
  );
}

/** One pair on a page: pair, direction and setup in one line, then notes with pasted photos. */
function EntryBlock({ entry: e, pairs, setups, live, autoFocus, onChange, onRemove }: { entry: Entry; pairs: string[]; setups: string[]; live: boolean; autoFocus: boolean; onChange: (p: Partial<Entry>) => void; onRemove: () => void }) {
  const [picking, setPicking] = useState(!e.pair);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.querySelector<HTMLInputElement>('input')?.focus();
  }, [autoFocus]);
  return (
    <section className="weekend-entry" ref={ref} aria-label={e.pair || 'New pair'}>
      <div className="weekend-entry__head">
        {picking ? (
          // The picker reports every keystroke: close it on a known pair, or when you leave it.
          <div className="weekend-entry__pair" onBlur={(ev) => !ev.currentTarget.contains(ev.relatedTarget as Node | null) && e.pair && setPicking(false)}>
            <PairPicker value={e.pair} options={pairs} label="Pair" placeholder="Pair…" onChange={(pair) => (onChange({ pair }), pairs.includes(pair) && setPicking(false))} />
          </div>
        ) : (
          <button className="weekend-entry__name" onClick={() => setPicking(true)} title="Change pair">
            {e.pair}
          </button>
        )}
        <Pills label={`${e.pair || 'Pair'} direction`} options={BIASES} value={e.bias} onChange={(bias) => onChange({ bias })} />
        <TagChip label="Setups you're looking for" empty="+ Setups" options={setups} value={e.setup ? e.setup.split(', ') : []} onChange={(v) => onChange({ setup: v.join(', ') })} />
        <button className="btn btn--sm btn--ghost weekend-entry__remove" aria-label={`Remove ${e.pair || 'pair'}`} onClick={onRemove}>
          <Icon name="x" size={14} />
        </button>
      </div>
      <LazyPageEditor doc={e.doc} remote={live} placeholder="Notes, or paste a chart…" onChange={(doc, text) => onChange({ doc, text })} />
    </section>
  );
}

/** Sunday: Mark's pairs against your latest forecast, and where each gap was. */
function Compare({ w, onGap }: { w: Weekend; onGap: (pair: string, g: Gap) => void }) {
  const rows = compareWeek(w);
  if (!rows.length) return null;
  const counts = rows.reduce<Record<string, number>>((c, r) => ({ ...c, [r.result]: (c[r.result] ?? 0) + 1 }), {});
  return (
    <section className="weekend-compare" aria-label="You and Mark">
      <h3 className="weekend-compare__title">You and Mark</h3>
      <p className="small muted">
        Against your {w.sheets.sat.some((e) => e.pair) ? 'Saturday' : 'Friday'} forecast ·{' '}
        {(['agree', 'different', 'missed', 'mine'] as const).filter((k) => counts[k]).map((k) => `${counts[k]} ${COMPARE_LABEL[k].toLowerCase()}`).join(' · ')}
      </p>
      <ul className="weekend-compare__rows">
        {rows.map((r) => {
          const gap = w.gaps[r.pair] ?? { parts: [], note: '' };
          const open = r.result === 'different' || r.result === 'missed';
          return (
            <li key={r.pair} className="weekend-compare__row">
              <div className="weekend-compare__line">
                <strong>{r.pair}</strong>
                <span className="small">You: {r.mine ? r.mine.bias ?? '—' : '—'}</span>
                <span className="small">Mark: {r.mark ? r.mark.bias ?? '—' : '—'}</span>
                <span className={`weekend-tag weekend-tag--${r.result}`}>{COMPARE_LABEL[r.result]}</span>
              </div>
              {open && (
                <div className="weekend-compare__gap">
                  <span className="small muted">Where was the gap?</span>
                  <div className="weekend-pills" role="group" aria-label={`${r.pair}: where was the gap`}>
                    {GAP_PARTS.map((p) => (
                      <button key={p} type="button" className={`tag-toggle tag-toggle--neutral ${gap.parts.includes(p) ? 'is-active' : ''}`} aria-pressed={gap.parts.includes(p)} onClick={() => onGap(r.pair, { ...gap, parts: gap.parts.includes(p) ? gap.parts.filter((x) => x !== p) : [...gap.parts, p] })}>
                        {p}
                      </button>
                    ))}
                  </div>
                  <input className="input" placeholder="What detail was missing?" value={gap.note} aria-label={`${r.pair}: missing detail`} onChange={(ev) => onGap(r.pair, { ...gap, note: ev.target.value })} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
