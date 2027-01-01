import { NumberInput } from '../../ui/NumberInput';
import { uniqueNoCase } from '../../domain/text/uniqueNoCase';
import { RatingCircles } from '../../ui/RatingCircles';
import { useSlide } from '../../ui/motion';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { NotesEditor, saveBody } from '../../ui/NotesEditor';
import { LessonsContext } from '../lab/saveLesson';
import { TRADE_FIELDS } from '../../domain/fields/registry';
import { PairPicker } from '../../ui/PairPicker';
import type { DataSourceConnector, SourceProperty } from '../../domain/source/types';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import type { TradeSync } from '../../domain/trades/writeback';
import { fmtDate, Icon, Spinner } from '../../ui/primitives';
import { PageWindow } from '../../ui/PageWindow';
import { PhotoNotes } from '../../ui/PhotoNotes';
import { toShot, type Shot } from '../moments/MomentDialog';
import { plainError } from '../../domain/plainError';
import { TagPicker } from '../../ui/TagPicker';
import { setupKey, setupTags } from '../../domain/analytics/strategy';
import { centreTarget } from '../../domain/centre/settings';
import { loadLabProjects } from '../../domain/lab/projects';
import { uploadImage } from '../../sources/http/db';
import { ensureColumn } from '../../sources/http/reviewPublisher';
import { rulesFor, yearRules } from '../../domain/review/yearState';
import { CUSTOM_TAG_PREFIX } from '../../domain/import/importService';

/** Everything you log at the time of the trade, in one list. Post-trade fields are filled in later, in the weekly review. */
/** Three short steps instead of one long sheet; you can log from any step once the trade's basics are in. */
const STEPS = [
  { title: 'The trade', fields: ['currency_pair', 'setup', 'direction', 'risk_percentage', 'stop_loss_pips', 'trade_date', 'account', 'profit_loss_percentage', 'missed_reason', 'trading_session', 'timeframe', 'entry_type', 'management_style'] },
  { title: 'Why you took it', fields: ['tags', 'pre_positive_tags', 'pre_negative_tags', 'additional_tags', 'pre_psychology_tags', 'technical_tags', 'psychology_tags', 'trade_grade', 'execution_rating', 'rules_broken'] },
  { title: 'Notes & photos', fields: [] },
];
/** Older tag columns, hidden once the journal has the pre-trade ones. */
const OLD_PRE = ['technical_tags', 'psychology_tags'];
/** Values most traders repeat trade to trade, pre-filled from the last trade logged here. */
const REMEMBER = ['account', 'risk_percentage', 'trading_session', 'timeframe', 'management_style', 'entry_type'];
const MEMORY_KEY = 'tradelens.quicklog.v1';

function remembered(): Record<string, TradeFieldValue> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(MEMORY_KEY) ?? '{}');
    return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => REMEMBER.includes(k))) : {};
  } catch {
    return {};
  }
}
function remember(values: Record<string, TradeFieldValue>) {
  try {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(Object.fromEntries(REMEMBER.filter((k) => values[k] !== null && values[k] !== undefined && values[k] !== '').map((k) => [k, values[k]]))));
  } catch {
    // Storage unavailable: the next log just starts blank.
  }
}
/** Step 1 shows these first, then the rest of the step. */
const MAIN = ['currency_pair', 'setup', 'direction', 'risk_percentage', 'stop_loss_pips', 'trade_date', 'account'];
const REQUIRED = new Set(['trade_date', 'currency_pair', 'setup', 'risk_percentage', 'profit_loss_percentage']);
/** A Lab test: its conditions must be filled in to compare like with like; no account or psychology (it isn't live). */
const TEST_REQUIRED = new Set([...REQUIRED, 'trading_session', 'timeframe', 'entry_type']);
const NOT_IN_TESTS = new Set(['rules_broken', 'account', 'pre_psychology_tags', 'during_psychology_tags', 'management_tags', 'post_psychology_tags', 'psychology_tags', 'behaviour_tags', 'psychology_review_tags', 'missed_reason']);
const KIND_LABEL = { taken: 'Taken', missed: 'Missed', backtest: 'Test' };
const DEF = new Map(TRADE_FIELDS.map((f) => [f.key, f]));
const today = () => new Date().toLocaleDateString('en-CA');
export { matchPair } from '../../ui/PairPicker';

/**
 * The journal for an account with no Notion: every Log trade field, with pairs and tags already used
 * offered as choices (new ones can still be typed).
 */
export function localJournal(trades: StandardTrade[]): Record<string, SourceProperty> {
  const used = (k: string) =>
    [...new Set(trades.flatMap((t) => {
      const v = k in t ? (t as unknown as Record<string, TradeFieldValue>)[k] : t.optional[k];
      return Array.isArray(v) ? v : typeof v === 'string' && v ? [v] : [];
    }))].sort();
  const fixed: Record<string, string[]> = { direction: ['Long', 'Short'], trade_status: ['Taken', 'Missed', 'Open', 'Backtest'] };
  const keys = [...STEPS.flatMap((s) => s.fields).filter((k) => !OLD_PRE.includes(k)), 'trade_status', 'trade_notes'];
  return Object.fromEntries(
    keys.map((k) => {
      const def = DEF.get(k)!;
      const list = def.valueKind === 'string_list';
      // Every text field offers what's been used before (a new value can still be typed).
      const options = fixed[k] ?? (list || def.valueKind === 'string' ? uniqueNoCase(used(k)) : undefined);
      const type = list ? 'multi_select' : options?.length ? 'select' : def.valueKind === 'number' ? 'number' : def.valueKind === 'date' ? 'date' : 'text';
      return [k, { id: k, name: def.label, type, nativeType: type, options } as SourceProperty];
    }),
  );
}

/** "Log trade": the pre-trade basics, written straight to a new page in the Notion journal. */
export function QuickLogDialog({
  open,
  onClose,
  onSaving,
  sync,
  connector,
  datasets,
  prefill,
  local,
  pairs = [],
  history = [],
  planTags = {},
}: {
  /** Past trades, to offer each tag field's tags used with the chosen setup first. */
  history?: StandardTrade[];
  /** Trading plan tags by setup (setupKey), shown with that setup's tags. */
  planTags?: Record<string, string[]>;
  /** Every pair traded, offered next to the journal's own pair options (a new Lab project starts with none). */
  pairs?: string[];
  open: boolean;
  /** An account with no Notion: the account's trades, and the trade is saved in Tradelens only. */
  local?: StandardTrade[];
  /** Values to start with, e.g. a Moment's pair and setup on "Took it". */
  prefill?: Record<string, TradeFieldValue>;
  onClose: () => void;
  /** Called as the window closes, with the save still running behind it. If it fails, the window reopens with the trade kept. */
  onSaving: (saving: Promise<StandardTrade>) => void;
  sync: TradeSync;
  connector: DataSourceConnector;
  /** Journals with trades in Tradelens, most recent first. */
  datasets: { id: string; name: string }[];
}) {
  const [datasetId, setDatasetId] = useState('');
  const [props, setProps] = useState<Record<string, SourceProperty> | null>(null);
  const [values, setValues] = useState<Record<string, TradeFieldValue>>({});
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const [step, setStep] = useState(0);
  const stepsRef = useRef<HTMLElement>(null);
  useSlide(stepsRef, String(step));
  // Why the last background save failed, shown when the window reopens with that trade.
  const failed = useRef<string | null>(null);
  const [kind, setKind] = useState<keyof typeof KIND_LABEL>('taken');
  // Places beside the first one (datasetId): test projects, or the journal next to a project.
  const [also, setAlso] = useState<string[]>([]);
  // A Lab project's own tag categories (e.g. Management → Manual close): its multi-select columns no field uses.
  const [cats, setCats] = useState<{ id: string; name: string; options: string[] }[]>([]);
  const [catValues, setCatValues] = useState<Record<string, string[]>>({});
  const [newCat, setNewCat] = useState('');
  const [shots, setShots] = useState<Shot[]>([]);
  const [notes, setNotes] = useState('');
  const doc = useRef<unknown[]>([]);
  const pages = useContext(LessonsContext)?.pages;
  const missedTrade = kind === 'missed';
  // × or Escape keeps a half-filled trade for next time; Cancel and logging it start fresh.
  const keep = useRef(false);

  // Your Trading Centre journal; Lab projects being tested can be picked instead.
  // Never a test project, though one may hold your latest trade (datasets are sorted by it).
  const home = () => {
    const tests = new Set(loadLabProjects().map((p) => p.datasetId));
    const centre = centreTarget('trades');
    return (centre && !tests.has(centre) && datasets.some((d) => d.id === centre) ? centre : (datasets.find((d) => !tests.has(d.id)) ?? datasets[0])?.id) || '';
  };
  // Projects still being tested, plus one opened from its own page whatever its verdict.
  const projects = useMemo(() => (open ? loadLabProjects().filter((p) => (p.verdict === 'Testing' && !p.archived) || p.datasetId === datasetId) : []), [open, datasetId]);
  const project = projects.find((p) => p.datasetId === datasetId) ?? null;
  useEffect(() => {
    if (open) {
      const kept = keep.current;
      // A project's "Log trade" opens with that project picked.
      const lab = typeof prefill?.lab_project === 'string' ? prefill.lab_project : null;
      if (!keep.current || prefill) {
        // A test's "+ Log result" prefills trade_status: backtest, which picks the Backtest button instead.
        const { trade_status: pickKind, lab_project: _lab, ...rest } = prefill ?? {};
        setValues({ ...remembered(), trade_date: today(), ...rest });
        setKind(lab ? 'backtest' : pickKind === 'backtest' || pickKind === 'missed' ? pickKind : 'taken');
        setShots([]);
        setNotes('');
        doc.current = [];
        setStep(0);
        setAlso([]);
        setCatValues({});
      }
      keep.current = false;
      setState(failed.current ? { kind: 'error', message: failed.current } : { kind: 'idle' });
      failed.current = null;
      setDatasetId((id) => lab ?? ((kept && id) || home()));
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // A journal's columns (by field key) with their options and number formats. A Lab project is in Notion even when you log to Tradelens.
  const isProject = (id: string) => loadLabProjects().some((p) => p.datasetId === id);
  const readJournal = async (id: string) => {
    if (local && !isProject(id)) return { props: localJournal(local), cats: [] };
    let schema = await connector.getSchema(id);
    let cols = await sync.columnsFor(id, schema);
    // Stop loss size is asked for on every trade: a journal without the column gets one, once.
    // Additional tags too, in your journal (in a Lab project it would read as one of its own categories).
    // Rules broken only once a year review has saved rules.
    const add = ([['stop_loss_pips', 'SL (pips)', 'number'], ['additional_tags', 'Additional tags', 'multi_select'], ['rules_broken', 'Rules broken', 'multi_select']] as const).filter(
      ([k]) => !cols[k] && (k === 'stop_loss_pips' || !isProject(id)) && (k !== 'rules_broken' || !!yearRules()),
    );
    for (const [k, name, type] of add) {
      try {
        await sync.addColumn(id, k, await ensureColumn('/api/notion', id, name, type), name);
      } catch {
        // Demo, offline or no edit access: log without it.
      }
    }
    if (add.length) {
      schema = await connector.getSchema(id);
      cols = await sync.columnsFor(id, schema);
    }
    const byId = new Map(schema.properties.map((p) => [p.id, p]));
    // In a project every multi-select but Tags is one of its own categories, whatever field its name looks like.
    // Psychology columns stay out: a test isn't live.
    const psych = new Set(Object.entries(cols).flatMap(([k, c]) => (NOT_IN_TESTS.has(k) ? [c] : [])));
    // In the main journal a category is any multi-select Tradelens doesn't already read as a field (analytics keeps those as custom tag groups).
    const mapped = new Set(Object.values(cols));
    const cat = (c: string, k?: string) =>
      byId.get(c)?.type === 'multi_select' && (isProject(id) ? k !== 'tags' && c !== cols.tags && !psych.has(c) : !mapped.has(c));
    return {
      props: Object.fromEntries(Object.entries(cols).flatMap(([k, c]) => (byId.has(c) && !cat(c, k) ? [[k, byId.get(c)!]] : []))) as Record<string, SourceProperty>,
      cats: schema.properties.filter((p) => cat(p.id)).map((p) => ({ id: p.id, name: p.name, options: p.options ?? [] })),
    };
  };
  const propsOf = async (id: string) => (await readJournal(id)).props;
  // A new category is a new multi-select column in this journal's (or project's) database only.
  const addCategory = async () => {
    const name = newCat.trim();
    const target = project?.datasetId ?? datasetId;
    if (!name || !target || (local && !project)) return;
    if (!/^[\w %&/().-]{1,60}$/.test(name)) return setState({ kind: 'error', message: 'Use letters, numbers and spaces for the category name.' });
    if (cats.some((c) => c.name.toLowerCase() === name.toLowerCase())) return setNewCat('');
    try {
      const id = await ensureColumn('/api/notion', target, name, 'multi_select');
      // A category named like a built-in field ("Management") would be matched to it: keep it a tag category.
      const cols = await sync.columnsFor(target, await connector.getSchema(target));
      for (const [k, c] of Object.entries(cols)) if (c === id) await sync.addColumn(target, k, '', name);
      setCats((cs) => [...cs, { id, name, options: [] }]);
      setNewCat('');
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't add that category.") });
    }
  };
  // Removing one deletes its column, which the server allows only while no trade has a tag in it.
  const removeCategory = async (c: { id: string; name: string }) => {
    if (!window.confirm(`Remove the "${c.name}" category? Only an unused one can go: trades with its tags keep it.`)) return;
    try {
      const res = await fetch('/api/notion/columns/remove', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ dataSourceId: project?.datasetId ?? datasetId, propertyId: c.id }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? `HTTP ${res.status}`);
      setCats((cs) => cs.filter((x) => x.id !== c.id));
      setCatValues(({ [c.id]: _gone, ...rest }) => rest);
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't remove that category.") });
    }
  };
  useEffect(() => {
    if (!open || !datasetId) return;
    setProps(null);
    // Switching Log to before the first journal's columns arrive: ignore the older reply.
    let stale = false;
    void (async () => {
      try {
        const { props: next, cats: found } = await readJournal(datasetId);
        if (stale) return;
        setProps(next);
        setCats(found);
        // Drop remembered values this journal can't take (a column it lacks, or an option it doesn't have).
        setValues((prev) =>
          Object.fromEntries(Object.entries(prev).filter(([k, v]) => k === 'trade_date' || (next[k] && (!next[k].options?.length || typeof v !== 'string' || next[k].options!.includes(v))))),
        );
      } catch (e) {
        if (!stale) setState({ kind: 'error', message: plainError(e, "Couldn't read the journal's columns.") });
      }
    })();
    return () => void (stale = true);
  }, [open, datasetId, sync, connector, local]);

  const statusOption = (re: RegExp) => props?.trade_status?.options?.find((o) => re.test(o)) ?? null;
  const canMiss = !!statusOption(/miss/i);
  // A select column gets a new "Open" option from Notion automatically; a status column needs one already.
  const openOption = statusOption(/^(open|running|in progress|active|still open)/i) ?? (props?.trade_status?.nativeType === 'select' ? 'Open' : null);
  // A select column can take a new "Backtest" option; a Notion status column can't.
  // A Backtests database needs no status: everything in it is a backtest.
  const testDb = !!project || /back.?test/i.test(datasets.find((d) => d.id === datasetId)?.name ?? '');
  const testOption = statusOption(/back.?test|^test/i) ?? (props?.trade_status?.nativeType === 'select' ? 'Backtest' : null);
  const noTest = kind === 'backtest' && !testOption && !testDb;
  // Whether the journal itself can hold a test: known while it's the one being read, else remembered from then.
  const [journalTests, setJournalTests] = useState(false);
  const [journalMisses, setJournalMisses] = useState(false);
  useEffect(() => {
    if (!props || datasetId !== home()) return;
    setJournalTests(!!statusOption(/back.?test|^test/i) || testDb);
    setJournalMisses(canMiss);
  }, [props, datasetId]); // eslint-disable-line react-hooks/exhaustive-deps
  const kinds: (keyof typeof KIND_LABEL)[] = ['taken', ...(journalMisses ? (['missed'] as const) : []), ...(kind === 'backtest' || journalTests || projects.length ? (['backtest'] as const) : [])];
  // Where it goes: Taken and Missed always to the journal, plus any projects ticked; a test to every database ticked.
  const picked = kind === 'backtest' ? [datasetId, ...also] : also;
  const place = (ids: string[], k: keyof typeof KIND_LABEL) => {
    // A project is read first when there is one, so its own tag categories show; the journal goes alongside.
    const first = k === 'backtest' ? (ids.find((id) => id !== home()) ?? ids[0] ?? home()) : home();
    setDatasetId(first);
    setAlso(ids.filter((id) => id !== first && (k === 'backtest' || id !== home())));
  };
  const toggle = (id: string) => {
    const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id];
    if (kind === 'backtest' && !next.length) return;
    place(next, kind);
  };
  const pickKind = (k: keyof typeof KIND_LABEL) => {
    const ids = picked.filter((id) => id !== home());
    setKind(k);
    place(k === 'backtest' && !ids.length ? [journalTests || !projects.length ? home() : projects[0].datasetId] : ids, k);
  };
  // A prefilled Missed (from a settled skip) falls back to Taken in a journal with no Missed status.
  useEffect(() => {
    if (props && kind === 'missed' && !canMiss) setKind('taken');
  }, [props, kind, canMiss]);
  // A taken trade with no P/L yet is logged as open (when the journal has an Open status) and closed later from the Journal.
  // A live test (e.g. a challenge trade) can be logged while it's still open, like a taken trade.
  const plOptional = (kind === 'taken' && !!openOption) || !!project;
  const closed = kind === 'taken' && !(plOptional && (values.profit_loss_percentage === undefined || values.profit_loss_percentage === null));
  const required = project ? TEST_REQUIRED : REQUIRED;
  const has = (k: string) => !!props?.[k] && (k !== 'missed_reason' || missedTrade) && (k !== 'tags' || !!project) && !(OLD_PRE.includes(k) && props.pre_positive_tags) && !((project || kind === 'backtest') && NOT_IN_TESTS.has(k));
  // A step with none of its columns in this journal is skipped; Context always has notes and photos.
  // A project's second step is its tags: its categories, even before any column has a value.
  const steps = STEPS.map((st, i) => ({ ...st, title: project && i === 1 ? 'Tags' : st.title, cats: (!!project || !local) && i === 1, fields: st.fields.filter(has), last: i === STEPS.length - 1 })).filter((st) => st.fields.length || st.cats || st.last);
  const at = Math.min(step, steps.length - 1);
  const current = steps[at];
  const set = (k: string, v: TradeFieldValue) => setValues((prev) => ({ ...prev, [k]: v }));
  const missing = [...required].filter((k) => props?.[k] && !(plOptional && k === 'profit_loss_percentage') && (values[k] === undefined || values[k] === null || values[k] === ''));

  const addFiles = async (files: Iterable<File>) => {
    try {
      const added = await Promise.all([...files].filter((f) => f.type.startsWith('image/')).map((f) => toShot(f, 'trade')));
      setShots((s) => [...s, ...added].slice(0, 6));
    } catch (e) {
      setState({ kind: 'error', message: plainError(e, "Couldn't add that photo.") });
    }
  };

  const submit = () => {
    const ds = datasets.find((d) => d.id === datasetId) ?? (project && { id: project.datasetId, name: project.name });
    if (!ds) return setState({ kind: 'error', message: 'Pick where to log this first.' });
    if (!props || missing.length || noTest) return;
    const extra: Record<string, TradeFieldValue> = {};
    const status = kind === 'missed' ? statusOption(/miss/i) : kind === 'backtest' ? testOption : closed ? statusOption(/taken/i) : openOption;
    if (status) extra.trade_status = status;
    if (props.review_status && closed) extra.review_status = 'Pending review';
    // Notes go in the journal's Notes column when it has one (Tradelens shows them there), else in the page itself.
    const inColumn = !!props.trade_notes && (local || notes.trim().length <= 2000);
    const images = shots.map(({ preview: _p, ...img }) => img);
    // shortcut: a tester's photo notes are kept in the trade's notes, not under each photo; store captions with the image if testers ask.
    const captions = local ? images.flatMap((img, i) => (img.caption?.trim() ? [`Photo ${i + 1}: ${img.caption.trim()}`] : [])) : [];
    const text = [notes.trim(), ...captions].filter(Boolean).join('\n');
    const picked = cats.filter((c) => catValues[c.id]?.length);
    const fields = { ...values, ...extra, ...(inColumn && text && { trade_notes: text }), ...Object.fromEntries(picked.map((c) => [`${CUSTOM_TAG_PREFIX}${c.name}`, catValues[c.id]])) };
    const toNotion = (p: Record<string, SourceProperty>) => (k: string, v: TradeFieldValue) => (DEF.get(k)?.unit === 'percent' && p[k]?.numberFormat === 'percent' && typeof v === 'number' ? v / 100 : v);
    const toLocal = (id: string) => local && id === home();
    const log = (f: Record<string, TradeFieldValue>) =>
      sync.log(ds, f, toNotion(props), { images: toLocal(ds.id) ? [] : images, notes: inColumn ? undefined : notes, columns: Object.fromEntries(picked.map((c) => [c.id, catValues[c.id]])) });
    // Each other project, and the journal's Missed copy, gets its own page written with that database's columns.
    const copy = async (id: string, name: string, f: Record<string, TradeFieldValue>, asTest: boolean) => {
      const p = await propsOf(id);
      // A project's own categories stay in that project.
      f = Object.fromEntries(Object.entries(f).filter(([k]) => !k.startsWith(CUSTOM_TAG_PREFIX)));
      const status = asTest ? (p.trade_status?.options?.find((o) => /back.?test|^test/i.test(o)) ?? 'Backtest') : f.trade_status;
      return sync.log({ id, name }, { ...f, trade_status: status ?? null, trade_notes: f.trade_notes ?? (notes.trim() || null) }, toNotion(p), { images: toLocal(id) ? [] : images });
    };
    // No Notion page to hold them: photos go to the account's image store, and the trade keeps their addresses.
    const first = toLocal(ds.id) && images.length ? Promise.all(images.map(uploadImage)).then((urls) => log({ ...fields, screenshots: urls })) : log(fields);
    // The journal beside a project is a test there too; projects take the trade as it is.
    const copies = also.map((id) => ({ id, asTest: id === home() }));
    const results = Promise.allSettled([
      first,
      ...copies.map((c) => first.then(() => copy(c.id, c.asTest ? (datasets.find((d) => d.id === c.id)?.name ?? 'Journal') : (projects.find((p) => p.datasetId === c.id)?.name ?? ''), fields, c.asTest))),
    ]);
    const saving = results.then((r) => {
      const bad = r.find((x) => x.status === 'rejected');
      if (bad) throw bad.reason;
      return (r[0] as PromiseFulfilledResult<StandardTrade>).value;
    });
    // Close now and save behind it. Nothing typed is lost: a failed save keeps this trade for the window to reopen with.
    void results.then((r) => {
      const ok = r[0].status === 'fulfilled';
      // The formatted notes (photos inline, bold...) stay in Tradelens; the column has the text.
      if (ok && inColumn && notes.trim()) saveBody(pages, `trade:${(r[0] as PromiseFulfilledResult<StandardTrade>).value.id}`, doc.current, notes);
      if (ok) remember(values);
      const bad = r.find((x): x is PromiseRejectedResult => x.status === 'rejected');
      if (!bad) return;
      keep.current = true;
      failed.current = `Not saved${local ? '' : ' to Notion'}: ${plainError(bad.reason)} Your trade is still here.`;
      if (!ok) return;
      // Saved where it could be: reopen with only the places that failed, so nothing is logged twice.
      // As tests: the trade itself is already in its first place.
      setKind('backtest');
      place(copies.filter((_, i) => r[i + 1].status === 'rejected').map((c) => c.id), 'backtest');
    });
    onSaving(saving);
    keep.current = false;
    onClose();
  };

  const input = (k: string) => {
    const def = DEF.get(k)!;
    const prop = props![k];
    const base = missedTrade && k === 'profit_loss_percentage' ? 'Would-be P/L %' : def.label;
    const label = `${base}${plOptional && k === 'profit_loss_percentage' ? ' (blank while it’s open)' : required.has(k) ? '' : ' (optional)'}`;
    const v = values[k];
    // Your year-review rules for this setup: tick any the trade broke (not ticked = followed).
    if (k === 'rules_broken') {
      const saved = yearRules();
      const mine = saved ? rulesFor(saved.rules, String(values.setup ?? '')) : [];
      const broke = Array.isArray(v) ? v : [];
      return mine.length ? (
        <div key={k} className="field">
          <span className="label">Your {saved!.year + 1} rules · tick any this trade broke</span>
          {mine.map((r) => (
            <label key={r.id} className="rule-check">
              <input type="checkbox" checked={broke.includes(r.text)} onChange={() => set(k, broke.includes(r.text) ? broke.filter((x) => x !== r.text) : [...broke, r.text])} />
              {r.text}
            </label>
          ))}
        </div>
      ) : null;
    }
    if (def.valueKind === 'string_list')
      return (
        <TagPicker
          key={k}
          label={label}
          tone="neutral"
          options={prop.options ?? []}
          value={Array.isArray(v) ? v : []}
          onChange={(x) => set(k, x)}
          suggested={setupTags(history, k, String(values.setup ?? ''), (planTags[setupKey(String(values.setup ?? ''))] ?? []).filter((t) => prop.options?.includes(t)))}
        />
      );
    if (k === 'execution_rating')
      return (
        <div key={k} className="field">
          <span className="label">Rating at the time (optional)</span>
          <RatingCircles label="Rating at the time" value={typeof v === 'number' ? v : null} onChange={(x) => set(k, x)} />
        </div>
      );
    // Two choices: one tap each, not a menu.
    if (k === 'direction' && prop.options?.length && prop.options.length <= 3)
      return (
        <div key={k} className="field">
          <span className="label" id="quick-log-direction">{label}</span>
          <span className="segmented segmented--pills" role="radiogroup" aria-labelledby="quick-log-direction">
            {prop.options.map((o) => (
              <button key={o} type="button" role="radio" aria-checked={v === o} className={v === o ? 'is-active' : ''} onClick={() => set(k, v === o ? null : o)}>
                {o}
              </button>
            ))}
          </span>
        </div>
      );
    // Several accounts on one trade: a multi-select column holds a list; a Tradelens journal keeps them as "A, B" (analytics splits it).
    if (k === 'account' && (prop.type === 'multi_select' || (local && !project))) {
      const picked = Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(/\s*,\s*/) : [];
      return (
        <div key={k} className="field">
          <TagPicker label={label} tone="neutral" options={[...new Set((prop.options ?? []).flatMap((o) => o.split(/\s*,\s*/)))]} value={picked} onChange={(x) => set(k, !x.length ? null : prop.type === 'multi_select' ? x : x.join(', '))} />
        </div>
      );
    }
    // Pairs (and, in a Tradelens journal, every text field): a search box with the values used before as buttons; a new one can be typed.
    // Pairs you've traded lately first, then the rest of the journal's.
    const choices = k === 'currency_pair' ? [...new Set([...pairs, ...(prop.options ?? [])])] : prop.options ?? [];
    if ((k === 'currency_pair' || (local && !project && def.valueKind === 'string')) && choices.length)
      return (
        <div key={k} className="field quick-log__pair">
          <span className="label">{label}</span>
          <PairPicker label={label} placeholder={k === 'currency_pair' ? undefined : 'Choose or type…'} value={typeof v === 'string' ? v : ''} options={choices} onChange={(x) => set(k, x || null)} />
        </div>
      );
    if (def.valueKind === 'string' && prop.options?.length)
      return (
        <label key={k} className="field">
          <span className="label">{label}</span>
          <span className="select">
            <select value={typeof v === 'string' ? v : ''} onChange={(e) => set(k, e.target.value || null)}>
              <option value="">Choose…</option>
              {prop.options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <Icon name="chevronDown" size={12} className="select__chevron" />
          </span>
          {k === 'account' && <span className="small muted">One trade on several accounts? Change Account to Multi-select in Notion.</span>}
        </label>
      );
    const numeric = def.valueKind === 'number';
    return (
      <label key={k} className="field">
        <span className="label">{label}</span>
        <span className={numeric && def.unit === 'percent' ? 'input-unit' : undefined}>
          {numeric ? (
            <NumberInput className="quick-log__input" value={v as number | null} onChange={(n) => set(k, n)} />
          ) : (
            <input className="quick-log__input" type={def.valueKind === 'date' ? 'date' : 'text'} value={v === null || v === undefined ? '' : String(v)} onChange={(e) => set(k, e.target.value)} />
          )}
          {numeric && def.unit === 'percent' && <span>%</span>}
        </span>
      </label>
    );
  };

  // Up front: the basics and a P/L that's required (missed and backtest trades).
  const up = (k: string) => MAIN.includes(k) || (k === 'profit_loss_percentage' && !plOptional) || (k === 'missed_reason' && missedTrade);
  const pair = typeof values.currency_pair === 'string' ? values.currency_pair : '';
  const date = typeof values.trade_date === 'string' && values.trade_date ? values.trade_date : today();
  return (
    <PageWindow open={open} title={`${project ? 'Log test' : 'Log trade'}${pair ? ` · ${pair}` : ''}`} status={state.kind === 'error' ? 'Not saved' : undefined} onClose={() => ((keep.current = true), onClose())}>
      <div className="moment-page" onPaste={(e) => e.clipboardData.files.length && void addFiles(e.clipboardData.files)}>
        {(kinds.length > 1 || projects.length > 0) && (
          <div className="moment-page__tags">
            <span className="moment-page__group" role="radiogroup" aria-label="Trade type">
              {kinds.map((k) => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} className={`tag-toggle tag-toggle--neutral ${kind === k ? 'is-active' : ''}`} onClick={() => pickKind(k)}>
                  {KIND_LABEL[k]}
                </button>
              ))}
            </span>
            {/* A trade can also be a test in projects; a test can go in several (e.g. a recap that is also a 3 touch). Each gets its own page. */}
            {projects.length > 0 && (
              <span className="moment-page__group" role="group" aria-label={kind === 'backtest' ? 'Test in' : 'Also a test in'}>
                <span className="small muted">{kind === 'backtest' ? 'Test in' : 'Also a test in'}</span>
                {kind === 'backtest' && journalTests && (
                  <button type="button" aria-pressed={picked.includes(home())} className={`tag-toggle tag-toggle--neutral ${picked.includes(home()) ? 'is-active' : ''}`} onClick={() => toggle(home())}>
                    Journal
                  </button>
                )}
                {projects.map((p) => (
                  <button key={p.datasetId} type="button" aria-pressed={picked.includes(p.datasetId)} className={`tag-toggle tag-toggle--neutral ${picked.includes(p.datasetId) ? 'is-active' : ''}`} onClick={() => toggle(p.datasetId)}>
                    {p.name}
                  </button>
                ))}
              </span>
            )}
          </div>
        )}
        <article className="moment-page__sheet quick-log">
          <h2 className="moment-page__title">{project ? `Log test · ${project.name}` : 'Log trade'}</h2>
          <p className="moment-page__date">{fmtDate(date)}</p>
          {state.kind === 'error' && (
            <p className="notice notice--error" role="alert">
              <Icon name="alert" size={14} /> {state.message}
            </p>
          )}
          {!props ? (
            state.kind !== 'error' && (
              <p className="muted">
                <Spinner /> Reading your journal…
              </p>
            )
          ) : (
            <>
              <nav className="quick-log__steps" aria-label="Steps" ref={stepsRef}>
                {steps.map((st, i) => (
                  <button key={st.title} type="button" className={`quick-log__step ${i === at ? 'is-active' : i < at ? 'is-done' : ''}`} aria-current={i === at ? 'step' : undefined} onClick={() => setStep(i)}>
                    <span className="quick-log__step-n">{i < at ? <Icon name="check" size={12} /> : i + 1}</span>
                    {st.title}
                  </button>
                ))}
              </nav>
              <div className="quick-log__body">
                {/* Step 1 shows every field at once (main ones first), no "More details" fold. */}
                {current.fields.length > 0 && <div className="quick-log__grid">{(at === 0 ? [...current.fields.filter(up), ...current.fields.filter((k) => !up(k))] : current.fields).map(input)}</div>}
                {current.cats && (
                  <div className="quick-log__cats">
                    {cats.map((c) => (
                      <div key={c.id} className="quick-log__cat">
                        <TagPicker
                          label={c.name}
                          tone="neutral"
                          options={c.options}
                          value={catValues[c.id] ?? []}
                          onChange={(x) => setCatValues((v) => ({ ...v, [c.id]: x }))}
                          // This database's earlier trades with the same setup: their tags come up first.
                          suggested={setupTags(history.filter((t) => t.source.datasetId === (project?.datasetId ?? datasetId)), `${CUSTOM_TAG_PREFIX}${c.name}`, String(values.setup ?? ''))}
                        />
                        <button type="button" className="icon-btn quick-log__cat-remove" aria-label={`Remove the ${c.name} category`} title="Remove category" onClick={() => void removeCategory(c)}>
                          <Icon name="x" size={12} />
                        </button>
                      </div>
                    ))}
                    <form className="quick-log__new-cat" onSubmit={(e) => (e.preventDefault(), void addCategory())}>
                      <input className="input" value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder={cats.length ? '+ New category' : '+ New category, e.g. Management or Structure'} aria-label="New tag category" />
                    </form>
                    <p className="small muted">{project ? `Categories and their tags belong to ${project.name} only.` : 'Each category is its own tag column in your journal and its own filter in Analyse.'}</p>
                  </div>
                )}
                {current.last && (
                  <>
                    <h3>Notes</h3>
                    <NotesEditor
                      initial={doc.current}
                      text={notes}
                      placeholder="Write freely: paste charts into the text, select words for bold or italic"
                      onChange={(text, next) => {
                        doc.current = next;
                        setNotes(text);
                      }}
                    />
                    <PhotoNotes shots={shots} onChange={setShots} onFiles={(f) => void addFiles(f)} />
                  </>
                )}
              </div>
            </>
          )}
        </article>
        <footer className="moment-page__foot">
          {at > 0 ? (
            <button className="btn btn--ghost" onClick={() => setStep(at - 1)}>
              Back
            </button>
          ) : (
            <button className="btn btn--ghost" onClick={onClose}>
              Cancel
            </button>
          )}
          {noTest && props && <span className="small muted quick-log__missing">This journal can't mark a backtest: pick a Backtests database, or add a Backtest option to its Status.</span>}
          {missing.length > 0 && props && (
            <span className="small muted quick-log__missing" title={`Needs ${missing.map((k) => DEF.get(k)!.label.toLowerCase()).join(', ')}`}>
              {missing.length <= 2 ? `Needs ${missing.map((k) => DEF.get(k)!.label.toLowerCase()).join(' and ')}` : `${missing.length} fields to fill`}
            </span>
          )}
          {!current?.last && props && (
            <button className="btn btn--ghost btn--appear" onClick={submit} disabled={missing.length > 0 || noTest}>
              Log now
            </button>
          )}
          {current?.last || !props ? (
            <button className="btn btn--primary" onClick={submit} disabled={!props || missing.length > 0 || noTest}>
              {project ? 'Log test' : 'Log trade'}
            </button>
          ) : (
            <button className="btn btn--primary" onClick={() => setStep(at + 1)}>
              Next
            </button>
          )}
        </footer>
      </div>
    </PageWindow>
  );
}
