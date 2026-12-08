import { originalRating, ratingGaps, reviewRating } from '../../domain/review/rating';
import { REVIEW_STATUS, reviewProgress, reviewState, type ReviewState } from '../../domain/review/tradeReview';
import { behaviourTone } from '../../domain/tags/tags';
import type { SyncState } from '../../domain/trades/writeback';
import { TagPicker } from '../../ui/TagPicker';
import type { StandardTrade, TradeFieldValue } from '../../domain/trades/types';
import { fmtDate, fmtR, Icon, signTone } from '../../ui/primitives';

type Tone = 'gain' | 'loss' | 'neutral';

/** The tag fields a trade card edits, before and after the trade. */
const PRE: { key: string; label: string }[] = [
  { key: 'technical_tags', label: 'Technical (why you entered)' },
  { key: 'psychology_tags', label: 'Psychology (going in)' },
];
const POST: { key: string; label: string }[] = [
  { key: 'behaviour_tags', label: 'Behaviour' },
  { key: 'technical_review_tags', label: 'Technical review' },
  { key: 'psychology_review_tags', label: 'Psychology review' },
];

const STATE_BADGE: Record<ReviewState, string> = { pending: 'badge--warning', ready: 'badge--info', reviewed: 'badge--positive' };
const SYNC_LABEL: Record<SyncState, string> = { pending: 'Saving…', failed: 'Not saved to Notion', conflict: 'Changed in Notion' };
const listOf = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
const behaviourToneOf = (tag: string): Tone => (behaviourTone(tag) === 'good' ? 'gain' : behaviourTone(tag) === 'bad' ? 'loss' : 'neutral');

/**
 * Weekly: every trade of the week as a card. Fill in or correct its pre- and
 * post-trade tags, re-rate it and note the lesson, without leaving the review.
 */
export function TradeReviewCards({
  trades,
  options,
  fields,
  syncState,
  onEdit,
  onRetry,
  onOverwrite,
  reflectionDone,
}: {
  trades: StandardTrade[];
  /** Known tags per field key (journal options plus tags already used). */
  options: Record<string, string[]>;
  /** Field keys the journal has a column for; null = edit everything locally. */
  fields: Set<string> | null;
  syncState: (t: StandardTrade) => SyncState | 'synced';
  onEdit: (t: StandardTrade, changes: Record<string, TradeFieldValue>) => void;
  onRetry: () => void;
  onOverwrite: (t: StandardTrade) => void;
  reflectionDone: boolean;
}) {
  const p = reviewProgress(trades);
  // Progressive disclosure: open only the next trade that needs assessing.
  const firstPending = trades.findIndex((t) => reviewState(t) === 'pending');
  const has = (k: string) => !fields || fields.has(k);
  const unsaved = trades.filter((t) => ['failed', 'conflict'].includes(syncState(t)));
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">This week's trades</h2>
          <p className="section-sub">
            Finish each trade's assessment here. Changes save to Notion as you go. Publishing the weekly review marks assessed trades as reviewed.
          </p>
        </div>
      </header>
      <div className="panel__body review-progress">
        <span className="strong">
          {p.reviewed} of {p.total} reviewed
        </span>
        <span className="review-progress__bar" aria-hidden="true">
          <span className="review-progress__reviewed" style={{ width: `${(p.reviewed / Math.max(1, p.total)) * 100}%` }} />
          <span className="review-progress__ready" style={{ width: `${(p.ready / Math.max(1, p.total)) * 100}%` }} />
        </span>
        <span className="muted small">
          {p.pending} awaiting assessment · {p.ready} ready for weekly review · Weekly reflection {reflectionDone ? 'published' : 'not published yet'}
        </span>
      </div>
      {unsaved.length > 0 && (
        <p className="notice notice--error rate-error" role="alert">
          <Icon name="alert" size={14} /> {unsaved.length} trade{unsaved.length === 1 ? '' : 's'} saved in Tradelens but not yet in Notion.{' '}
          <button className="btn btn--ghost btn--sm" onClick={onRetry}>
            Retry
          </button>
        </p>
      )}
      {trades.length === 0 ? (
        <p className="panel__body muted">No trades this week.</p>
      ) : (
        <ul className="trade-cards">
          {trades.map((t, i) => {
            const state = reviewState(t);
            const sync = syncState(t);
            const orig = originalRating(t);
            const rev = reviewRating(t);
            const picker = (f: { key: string; label: string }, toneOf?: (tag: string) => Tone) =>
              has(f.key) && (
                <TagPicker key={f.key} label={f.label} tone="neutral" toneOf={toneOf} options={options[f.key] ?? []} value={listOf(t.optional[f.key])} onChange={(v) => onEdit(t, { [f.key]: v })} />
              );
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
                    {t.source.recordUrl && (
                      <a className="icon-btn" href={t.source.recordUrl} target="_blank" rel="noreferrer" aria-label="Open in Notion" onClick={(e) => e.stopPropagation()}>
                        <Icon name="external" size={14} />
                      </a>
                    )}
                    <Icon name="chevronDown" size={14} className="trade-card__chev" />
                  </summary>
                  <div className="trade-card__body">
                    <div>
                      <h3 className="label trade-card__group">Before the trade</h3>
                      {PRE.map((f) => picker(f))}
                    </div>
                    <div>
                      <h3 className="label trade-card__group">After the trade</h3>
                      {POST.map((f) => picker(f, f.key === 'behaviour_tags' ? behaviourToneOf : undefined))}
                      {has('review_rating') && (
                        <div className="daily-field">
                          <span className="label">Review rating {orig !== null && <span className="muted">(at the time: {orig}/5)</span>}</span>
                          <span className="rate-picker" role="radiogroup" aria-label={`Review rating for ${t.currency_pair} on ${t.trade_date}`}>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <button key={n} role="radio" aria-checked={rev === n} className={`rate-picker__btn ${rev === n ? 'is-active' : ''}`} onClick={() => onEdit(t, { review_rating: rev === n ? null : n })}>
                                {n}
                              </button>
                            ))}
                          </span>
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
                      {sync === 'conflict' && (
                        <p className="notice notice--error" role="alert">
                          This trade was changed in Notion after your last sync. Sync to load the Notion version, or{' '}
                          <button className="btn btn--ghost btn--sm" onClick={() => onOverwrite(t)}>
                            keep my changes
                          </button>
                        </p>
                      )}
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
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
