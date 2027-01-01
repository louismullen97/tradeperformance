import { setupTags } from '../../domain/analytics/strategy';
import { RatingCircles } from '../../ui/RatingCircles';
import { pulse } from '../../ui/motion';
import { createContext, useContext, useState } from 'react';
import { plainError } from '../../domain/plainError';
import { sendTradeEdit } from '../../sources/http/reviewPublisher';
import { forgetImages, TradeImages } from '../journal/TradeImages';
import { toShot, type Shot } from '../moments/MomentDialog';
import { PhotoNotes } from '../../ui/PhotoNotes';
import { originalRating, ratingGaps, reviewRating } from '../../domain/review/rating';
import { REVIEW_STATUS, reviewProgress, reviewState, type ReviewState } from '../../domain/review/tradeReview';
import { hasNewTags, psychologyTone, type TagTone } from '../../domain/tags/tags';
import type { SyncState } from '../../domain/trades/writeback';
import type { TradeEditing } from './useTradeEditing';
import { TagPicker } from '../../ui/TagPicker';
import type { StandardTrade } from '../../domain/trades/types';
import { fmtDate, fmtR, Icon, signTone } from '../../ui/primitives';
import { LessonChip } from '../lab/LessonChip';
import { RelatedClips } from '../clips/ClipsView';

type Tone = 'gain' | 'loss' | 'neutral';

type Picker = { key: string; label: string; tone: (tag: string) => Tone };
const TONE: Record<TagTone, Tone> = { good: 'gain', bad: 'loss', neutral: 'neutral' };
const pos = () => 'gain' as const;
const neg = () => 'loss' as const;
const psy = (tag: string) => TONE[psychologyTone(tag)];
/** The tag fields a trade card edits, before and after the trade. */
const PRE: Picker[] = [
  { key: 'pre_positive_tags', label: 'Positive technicals', tone: pos },
  { key: 'pre_negative_tags', label: 'Negative technicals', tone: neg },
  { key: 'pre_psychology_tags', label: 'Psychology', tone: psy },
];
const POST: Picker[] = [
  { key: 'post_positive_tags', label: 'Positive technicals', tone: pos },
  { key: 'post_negative_tags', label: 'Negative technicals', tone: neg },
  { key: 'post_psychology_tags', label: 'Psychology', tone: psy },
];
/** Journals not yet moved to the six columns keep their older ones. */
const OLD_PRE: Picker[] = [
  { key: 'technical_tags', label: 'Technical (why you entered)', tone: () => 'neutral' },
  { key: 'psychology_tags', label: 'Psychology (going in)', tone: psy },
];
const OLD_POST: Picker[] = [
  { key: 'behaviour_tags', label: 'Behaviour', tone: psy },
  { key: 'technical_review_tags', label: 'Technical review', tone: () => 'neutral' },
  { key: 'psychology_review_tags', label: 'Psychology review', tone: psy },
];

const STATE_BADGE: Record<ReviewState, string> = { pending: 'badge--warning', ready: 'badge--info', reviewed: 'badge--positive' };
const SYNC_LABEL: Record<SyncState, string> = { pending: 'Saving…', failed: 'Not saved to Notion', conflict: 'Changed in Notion' };
const listOf = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);

/** A free-text column on the trade, saved when you leave the box. */
export function NoteField({ t, k, label, placeholder, onEdit }: { t: StandardTrade; k: string; label: string; placeholder: string; onEdit: TradeEditing['onEdit'] }) {
  const value = typeof t.optional[k] === 'string' ? (t.optional[k] as string) : '';
  return (
    <label className="daily-field">
      <span className="label">{label}</span>
      <textarea className={`textarea ${value ? 'is-logged' : ''}`} rows={2} placeholder={placeholder} defaultValue={value} onBlur={(e) => e.target.value !== value && (onEdit(t, { [k]: e.target.value || null }), void pulse(e.target))} />
    </label>
  );
}

/** One tag column showing only the picked tags; the full list opens on "+ Add". */
function TagRow({ f, options, value, onChange, suggested }: { f: Picker; options: string[]; value: string[]; onChange: (v: string[]) => void; /** Tags used with this setup, most used first. */ suggested?: { tag: string; count: number }[] | null }) {
  const [open, setOpen] = useState(false);
  if (open)
    return (
      <div className="tag-row is-open">
        <TagPicker label={f.label} tone="neutral" toneOf={f.tone} options={options} value={value} onChange={onChange} suggested={suggested} />
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(false)}>
          Done
        </button>
      </div>
    );
  return (
    <div className="tag-row">
      <span className="label">{f.label}</span>
      <div className="tag-row__tags">
        {value.map((v) => (
          <span key={v} className={`tag tag--${f.tone(v)}`}>
            {v}
          </span>
        ))}
        <button type="button" className="tag-row__add" onClick={() => setOpen(true)}>
          {value.length ? '+ Add more' : '+ Add'}
        </button>
      </div>
    </div>
  );
}

/** The post-trade assessment of one trade: pre- and post-trade tags, review rating and lesson. `tidy` (the trade page): one set of technicals, psychology before/during/after, picked tags only. */
export function TradeAssessment({ t, options, fields, syncState, onEdit, onOverwrite, tidy, history }: { t: StandardTrade; tidy?: boolean; /** Other trades: tags used with this setup are offered first. */ history?: StandardTrade[] } & Omit<TradeEditing, 'onRetry'>) {
  const has = (k: string) => !fields || fields.has(k);
  const orig = originalRating(t);
  const rev = reviewRating(t);
  const fresh = hasNewTags(t) || !!fields?.has('pre_positive_tags');
  const picker = (f: Picker) =>
    has(f.key) && <TagPicker key={f.key} label={f.label} tone="neutral" toneOf={f.tone} options={options[f.key] ?? []} value={listOf(t.optional[f.key])} onChange={(v) => onEdit(t, { [f.key]: v })} />;
  const rest = (
    <>
        {has('review_rating') && (
          <div className="daily-field">
            <span className="label">Review rating {orig !== null && <span className="muted">(at the time: {orig}/5)</span>}</span>
            <RatingCircles label={`Review rating for ${t.currency_pair} on ${t.trade_date}`} value={rev} onChange={(x) => onEdit(t, { review_rating: x })} />
          </div>
        )}
        {has('lesson') && (
          <label className="daily-field">
            <span className="label">Lesson</span>
            <textarea
              className="textarea"
              rows={2}
              placeholder="The one thing to take from this trade"
              defaultValue={typeof t.optional.lesson === 'string' ? t.optional.lesson : ''}
              onBlur={(e) => e.target.value !== (t.optional.lesson ?? '') && onEdit(t, { lesson: e.target.value || null })}
            />
          </label>
        )}
        {has('observations') && <NoteField t={t} k="observations" label="Observations" placeholder="Anything else you noticed on this trade" onEdit={onEdit} />}
        {syncState(t) === 'conflict' && (
          <p className="notice notice--error" role="alert">
            This trade was changed in Notion after your last sync. Sync to load the Notion version, or{' '}
            <button className="btn btn--ghost btn--sm" onClick={() => onOverwrite(t)}>
              keep my changes
            </button>
          </p>
        )}
        <LessonChip t={t} onEdit={onEdit} />
        <RelatedClips trade={t} />
        {has('review_status') && (
          <button
            className={`btn btn--sm trade-card__done ${reviewState(t) === 'reviewed' ? 'is-done' : 'btn--primary'}`}
            aria-pressed={reviewState(t) === 'reviewed'}
            title={reviewState(t) === 'reviewed' ? 'Click to mark it not reviewed' : undefined}
            onClick={(e) => {
              const card = e.currentTarget.parentElement;
              if (reviewState(t) === 'reviewed') {
                // Undo: back to whatever its tags and rating say.
                const back = { ...t, optional: { ...t.optional, review_status: null } };
                onEdit(t, { review_status: REVIEW_STATUS[reviewState(back)] });
                return;
              }
              onEdit(t, { review_status: REVIEW_STATUS.reviewed });
              void pulse(card);
            }}
          >
            <Icon name="check" size={14} /> {reviewState(t) === 'reviewed' ? 'Reviewed' : 'Review complete'}
          </button>
        )}
    </>
  );
  if (tidy && fresh) {
    const both = (a: string, b: string) => [...new Set([...listOf(t.optional[a]), ...listOf(t.optional[b])])];
    const opts = (...keys: string[]) => [...new Set(keys.flatMap((k) => options[k] ?? []))];
    // One set of technicals: shows pre and post together, saves to the pre column and empties the post one.
    const tech = (f: Picker, post: string) => (
      <TagRow
        key={f.key}
        f={f}
        options={opts(f.key, post)}
        value={both(f.key, post)}
        suggested={history && setupTags(history.filter((x) => x.id !== t.id), f.key, t.setup)}
        onChange={(v) => onEdit(t, { [f.key]: v, ...(listOf(t.optional[post]).length && has(post) ? { [post]: [] } : {}) })}
      />
    );
    const psyOpts = opts('pre_psychology_tags', 'during_psychology_tags', 'post_psychology_tags');
    const mind = (key: string, label: string) => (
      <TagRow key={key} f={{ key, label, tone: psy }} options={psyOpts} value={listOf(t.optional[key])} onChange={(v) => onEdit(t, { [key]: v })} suggested={history && setupTags(history.filter((x) => x.id !== t.id), key, t.setup)} />
    );
    return (
      <div className="trade-card__body trade-card__body--single">
        <div className="trade-view__cols">
          <div className="trade-view__group">
            <h4 className="trade-view__label">Technicals</h4>
            {tech({ key: 'pre_positive_tags', label: 'Positive', tone: pos }, 'post_positive_tags')}
            {tech({ key: 'pre_negative_tags', label: 'Negative', tone: neg }, 'post_negative_tags')}
            <TagRow f={{ key: 'additional_tags', label: 'Additional', tone: () => 'neutral' }} options={options.additional_tags ?? []} value={listOf(t.optional.additional_tags)} onChange={(v) => onEdit(t, { additional_tags: v })} suggested={history && setupTags(history.filter((x) => x.id !== t.id), 'additional_tags', t.setup)} />
          </div>
          <div className="trade-view__group">
            <h4 className="trade-view__label">Management</h4>
            <TagRow f={{ key: 'management_tags', label: 'Management', tone: () => 'neutral' }} options={options.management_tags ?? []} value={listOf(t.optional.management_tags)} onChange={(v) => onEdit(t, { management_tags: v })} suggested={history && setupTags(history.filter((x) => x.id !== t.id), 'management_tags', t.setup)} />
          </div>
          <div className="trade-view__group">
            <h4 className="trade-view__label">Psychology</h4>
            {mind('pre_psychology_tags', 'Before')}
            {mind('during_psychology_tags', 'During')}
            {has('post_psychology_tags') && mind('post_psychology_tags', 'After')}
          </div>
          <div className="trade-view__group">
            <h4 className="trade-view__label">Rating &amp; review</h4>
            {rest}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="trade-card__body">
      <div>
        <h3 className="label trade-card__group">Before the trade</h3>
        {(fresh ? PRE : OLD_PRE).map(picker)}
      </div>
      <div>
        <h3 className="label trade-card__group">After the trade</h3>
        {(fresh ? POST : OLD_POST).map(picker)}
        {rest}
      </div>
    </div>
  );
}

/** Trades as collapsible assessment cards; only the next one awaiting assessment starts open. */
/** Opens a trade's full page in a window over the review; given by the page that can show it. */
export const OpenTrade = createContext<((t: StandardTrade) => void) | null>(null);

function OpenTradeButton({ t }: { t: StandardTrade }) {
  const open = useContext(OpenTrade);
  return open ? (
    <button type="button" className="icon-btn" aria-label={`Open ${t.currency_pair} trade`} title="Open the trade: notes, photos and tags" onClick={(e) => (e.preventDefault(), e.stopPropagation(), open(t))}>
      <Icon name="file" size={14} />
    </button>
  ) : null;
}

export function TradeCards({ trades, ...edit }: { trades: StandardTrade[] } & TradeEditing) {
  const firstPending = trades.findIndex((t) => reviewState(t) === 'pending');
  const unsaved = trades.filter((t) => ['failed', 'conflict'].includes(edit.syncState(t)));
  return (
    <>
      {unsaved.length > 0 && (
        <p className="notice notice--error rate-error" role="alert">
          <Icon name="alert" size={14} /> {unsaved.length} trade{unsaved.length === 1 ? '' : 's'} saved in Taurus but not yet in Notion.{' '}
          <button className="btn btn--ghost btn--sm" onClick={edit.onRetry}>
            Retry
          </button>
        </p>
      )}
      <ul className="trade-cards">
        {trades.map((t, i) => {
          const state = reviewState(t);
          const sync = edit.syncState(t);
          return (
            <li key={t.id}>
              <details className="trade-card" open={i === firstPending}>
                <summary className="trade-card__head">
                  <span className="rate-row__main">
                    <span className="strong">
                      {t.currency_pair} <span className="muted">· {t.setup}</span>
                    </span>
                    <span className="muted small">{fmtDate(t.trade_date)}</span>
                  </span>
                  <span className={`num ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</span>
                  <span className={`badge ${STATE_BADGE[state]}`}>{REVIEW_STATUS[state]}</span>
                  {sync !== 'synced' && <span className={`badge ${sync === 'pending' ? 'badge--info' : 'badge--negative'}`}>{SYNC_LABEL[sync]}</span>}
                  <OpenTradeButton t={t} />
                  {t.source.recordUrl && (
                    <a className="icon-btn" href={t.source.recordUrl} target="_blank" rel="noreferrer" aria-label="Open in Notion" onClick={(e) => e.stopPropagation()}>
                      <Icon name="external" size={14} />
                    </a>
                  )}
                  <Icon name="chevronDown" size={14} className="trade-card__chev" />
                </summary>
                <TradeAssessment t={t} {...edit} tidy history={trades} />
              </details>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/**
 * Weekly: every trade of the week as a card. Fill in or correct its pre- and
 * post-trade tags, re-rate it and note the lesson, without leaving the review.
 */
export function TradeReviewCards({ trades, ...edit }: { trades: StandardTrade[] } & TradeEditing) {
  const p = reviewProgress(trades);
  return (
    <section className="panel" id="review-trades">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Assess this week's trades</h2>
          <p className="section-sub">Tag what happened, re-rate each trade and note the lesson. Changes save to Notion as you go.</p>
        </div>
      </header>
      <div className="panel__body review-progress">
        <span className="strong">
          {p.reviewed + p.ready} of {p.total} assessed
        </span>
        <span className="review-progress__bar" aria-hidden="true">
          <span className="review-progress__reviewed" style={{ width: `${(p.reviewed / Math.max(1, p.total)) * 100}%` }} />
          <span className="review-progress__ready" style={{ width: `${(p.ready / Math.max(1, p.total)) * 100}%` }} />
        </span>
      </div>
      {trades.length === 0 ? <p className="panel__body muted">No trades this week.</p> : <TradeCards trades={trades} {...edit} />}
    </section>
  );
}

/** Where the rating at the time and the review rating disagree. */
export function RatingGapsPanel({ trades }: { trades: StandardTrade[] }) {
  const g = ratingGaps(trades);
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Rating gaps</h2>
          <p className="section-sub">Your rating at the time vs your review rating. Large drops show where in-the-moment judgement was generous.</p>
        </div>
        {g.lowSample && g.compared > 0 && <span className="low-sample">Low sample</span>}
      </header>
      {g.compared === 0 ? (
        <p className="panel__body muted">
          No trades re-rated yet. Give each trade a review rating in the Weekly review (or the "Review rating (1-5)" column in Notion) to see the gaps.
        </p>
      ) : (
        <div className="panel__body rating-gaps">
          <div className="rating-gaps__nums">
            <span>
              <span className="muted small">At the time</span>
              <strong className="rating-gaps__big">{g.avgOriginal}</strong>
            </span>
            <Icon name="arrowRight" size={14} />
            <span>
              <span className="muted small">On review</span>
              <strong className="rating-gaps__big">{g.avgReview}</strong>
            </span>
            <span className="muted small">
              average over {g.compared} trade{g.compared === 1 ? '' : 's'} ({g.compared} of {g.rated} rated trades re-rated)
            </span>
          </div>
          <ul className="gap-list rating-gaps__list">
            <li>
              <Icon name="alert" size={14} />
              <span>
                <strong>{g.overrated.length}</strong> trade{g.overrated.length === 1 ? '' : 's'} rated 2+ points higher at the time than on review
                {g.overratedTags.length > 0 && <> — most often tagged {g.overratedTags.map((x) => `“${x.tag}”`).join(', ')}</>}.
              </span>
            </li>
            <li>
              <Icon name="info" size={14} />
              <span>
                <strong>{g.underrated.length}</strong> trade{g.underrated.length === 1 ? '' : 's'} you were harder on at the time than on review.
              </span>
            </li>
          </ul>
        </div>
      )}
    </section>
  );
}

/** One missed trade as a dropdown: why you missed it, notes and photos, saved to its journal page. */
function MissedCard({ t, live, edit }: { t: StandardTrade; live: boolean; edit: TradeEditing }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [state, setState] = useState<{ sending?: boolean; error?: string; saved?: number }>({});
  const reason = typeof t.optional.missed_reason === 'string' ? t.optional.missed_reason : null;
  const savePhotos = async (card: Element | null) => {
    setState({ sending: true });
    try {
      await sendTradeEdit('/api/notion', { dataSourceId: t.source.datasetId, pageId: t.source.recordId, values: {}, images: shots.map(({ preview: _p, ...img }) => img) });
      forgetImages(t.id);
      setShots([]);
      setState({ saved: Date.now() });
      void pulse(card);
    } catch (e) {
      setState({ error: plainError(e, "Couldn't save the photos.") });
    }
  };
  return (
    <details className="trade-card">
      <summary className="trade-card__head">
        <span className="rate-row__main">
          <span className="strong">
            {t.currency_pair} <span className="muted">· {t.setup}</span>
          </span>
          <span className="muted small">
            {fmtDate(t.trade_date)}
            {reason && ` · ${reason}`}
          </span>
        </span>
        <span className={`num ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</span>
        <OpenTradeButton t={t} />
        <Icon name="chevronDown" size={14} className="trade-card__chev" />
      </summary>
      <div className="trade-card__body trade-card__body--single">
        {(!edit.fields || edit.fields.has('observations')) && <NoteField t={t} k="observations" label="Notes" placeholder="Why you missed it, and what you'd do next time" onEdit={edit.onEdit} />}
        {live && t.source.kind === 'notion' ? (
          <>
            <PhotoNotes
              key={state.saved}
              shots={shots}
              onChange={setShots}
              onFiles={(f) => void Promise.all([...f].filter((x) => x.type.startsWith('image/')).map((x) => toShot(x, 'missed'))).then((s) => setShots((cur) => [...cur, ...s].slice(0, 6)))}
              disabled={state.sending}
              saved={<TradeImages key={state.saved} trade={t} live inline />}
            />
            {shots.length > 0 && (
              <button className="btn btn--primary btn--sm trade-card__done btn--appear" onClick={(e) => void savePhotos(e.currentTarget.closest('.trade-card'))} disabled={state.sending}>
                {state.sending ? 'Saving…' : `Save ${shots.length} photo${shots.length === 1 ? '' : 's'}`}
              </button>
            )}
          </>
        ) : (
          <TradeImages trade={t} live={false} inline />
        )}
        <LessonChip t={t} onEdit={edit.onEdit} />
        <RelatedClips trade={t} />
        {state.error && <p className="notice notice--error" role="alert">{state.error}</p>}
      </div>
    </details>
  );
}

export function MissedTradeCards({ trades, live, ...edit }: { trades: StandardTrade[]; live: boolean } & TradeEditing) {
  return (
    <ul className="trade-cards">
      {trades.map((t) => (
        <li key={t.id}>
          <MissedCard t={t} live={live} edit={edit} />
        </li>
      ))}
    </ul>
  );
}
