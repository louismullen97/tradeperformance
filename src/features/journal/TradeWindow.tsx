import { journalLink } from '../../domain/journal/journalQuery';
import { tagGroups } from '../../domain/tags/tags';
import { tradeStatus } from '../../domain/trades/status';
import type { StandardTrade } from '../../domain/trades/types';
import { PageWindow } from '../../ui/PageWindow';
import { fmtDate, fmtPct, fmtR, Icon, signTone } from '../../ui/primitives';
import { NotesEditor } from '../../ui/NotesEditor';
import { TradeImages } from './TradeImages';

const KIND: Record<string, string> = { taken: 'Taken', missed: 'Missed', backtest: 'Backtest', open: 'Open' };

/** One trade as a pop-out page over wherever you are: result, tags, notes and screenshots. */
export function TradeWindow({ trade: t, live, onClose }: { trade: StandardTrade | null; live: boolean; onClose: () => void }) {
  if (!t) return null;
  const notes = typeof t.optional.trade_notes === 'string' ? t.optional.trade_notes.trim() : '';
  const groups = tagGroups([t]).map((g) => [g.label, g.values(t)] as const).filter(([, v]) => v.length > 0);
  const status = tradeStatus(t);
  return (
    <PageWindow open title={`${t.currency_pair} · ${fmtDate(t.trade_date)}`} onClose={onClose}>
      <article className="moment-page__sheet trade-window">
        <h2 className="moment-page__title">
          {t.currency_pair}
          {t.setup ? ` · ${t.setup}` : ''}
        </h2>
        <p className="trade-window__facts">
          <span className={`strong ${signTone(t.result_r)}`}>{fmtR(t.result_r)}</span>
          <span className={signTone(t.profit_loss_percentage)}>{fmtPct(t.profit_loss_percentage)}</span>
          <span className="muted">
            {KIND[status]} · {fmtDate(t.trade_date)}
          </span>
        </p>
        {groups.map(([label, tags]) => (
          <div key={label} className="trade-window__group">
            <span className="label">{label}</span>
            <span className="trade-window__tags">
              {tags.map((x) => (
                <span key={x} className="tag">
                  {x}
                </span>
              ))}
            </span>
          </div>
        ))}
        {notes && <NotesEditor key={notes} bodyId={`trade:${t.id}`} text={notes} editable={false} />}
        <TradeImages trade={t} live={live} />
        <p className="trade-window__links">
          {status === 'taken' && (
            <a className="link small" href={journalLink({ trade: t.id })} onClick={onClose}>
              Open in Journal
            </a>
          )}
          {t.source.recordUrl && (
            <a className="link small" href={t.source.recordUrl} target="_blank" rel="noreferrer">
              Open in Notion <Icon name="external" size={12} />
            </a>
          )}
        </p>
      </article>
    </PageWindow>
  );
}
