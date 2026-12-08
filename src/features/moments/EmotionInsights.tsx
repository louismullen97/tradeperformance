import { DEFAULT_SKIP_R, emotionInsights, MIN_EMOTION_SAMPLE, type EmotionRow, type Moment } from '../../domain/moments/moments';

const VERDICT: Record<EmotionRow['verdict'], { label: string; tone: string }> = {
  protecting: { label: 'Protecting you', tone: 'positive' },
  holding_back: { label: 'Holding you back', tone: 'negative' },
  mixed: { label: 'Mixed', tone: 'info' },
  too_few: { label: `Needs ${MIN_EMOTION_SAMPLE}+ skips`, tone: '' },
};

/** The one sentence worth reading first: the feeling with the clearest verdict. */
function headline(rows: EmotionRow[]): string | null {
  const back = rows.filter((r) => r.verdict === 'holding_back').sort((a, b) => b.rLeft - a.rLeft || b.missed - a.missed)[0];
  if (back)
    return `When you felt ${back.emotion.toLowerCase()}, ${back.missed} of ${back.goodSkips + back.missed} skips would have worked${back.rLeft ? `: about ${back.rLeft}R left on the table` : ''}. Skipping on that feeling is costing you.`;
  const good = rows.filter((r) => r.verdict === 'protecting').sort((a, b) => b.goodSkips - a.goodSkips)[0];
  if (good) return `When you felt ${good.emotion.toLowerCase()}, ${good.goodSkips} of ${good.goodSkips + good.missed} skips were right. Trust that instinct.`;
  return null;
}

/** Skipped setups grouped by the feeling you tagged: is that feeling protecting you or holding you back? */
export function EmotionInsights({ moments, title = 'Your skips by emotion' }: { moments: Moment[]; title?: string }) {
  const rows = emotionInsights(moments);
  if (rows.length === 0) return null;
  const top = headline(rows);
  return (
    <section className="panel" id="emotion-insights">
      <header className="panel__head">
        <div>
          <h2 className="section-title">{title}</h2>
          <p className="section-sub">From the setups you avoided or watched and later settled. Green: the skip was right. Red: it would have worked.</p>
        </div>
      </header>
      {top && <p className="panel__body emotion__headline">{top}</p>}
      <ul className="emotions">
        {rows.map((r) => {
          const decided = r.goodSkips + r.missed;
          const v = VERDICT[r.verdict];
          return (
            <li key={r.emotion} className="emotion">
              <span className="emotion__name strong">{r.emotion}</span>
              <span className="emotion__bar" role="img" aria-label={`${r.goodSkips} good skips, ${r.missed} missed`}>
                <span className="emotion__good" style={{ flexGrow: r.goodSkips }} />
                <span className="emotion__missed" style={{ flexGrow: r.missed }} />
                {decided === 0 && <span className="emotion__none" />}
              </span>
              <span className="emotion__counts small">
                <span className="num-gain">{r.goodSkips} good</span> · <span className="num-loss">{r.missed} missed</span>
                {r.noTrigger > 0 && <span className="muted"> · {r.noTrigger} no trigger</span>}
              </span>
              <span className="emotion__r small muted">{[r.rKept && `${r.rKept}R kept`, r.rLeft && `${r.rLeft}R left`].filter(Boolean).join(' · ')}</span>
              <span className={`badge ${v.tone ? `badge--${v.tone}` : ''}`}>{v.label}</span>
            </li>
          );
        })}
      </ul>
      <p className="panel__body small muted">R comes from what you entered when settling; a good skip with no R isn't counted here (the Old you chart assumes {DEFAULT_SKIP_R}R).</p>
    </section>
  );
}
