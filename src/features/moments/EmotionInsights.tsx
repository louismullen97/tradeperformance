import { DEFAULT_SKIP_R, emotionHeadline, emotionInsights, EMOTION_VERDICT, feelingsByType, type Moment } from '../../domain/moments/moments';


/** Skipped setups grouped by the feeling you tagged: is that feeling protecting you or holding you back? */
export function EmotionInsights({ moments, title = 'Your skips by emotion' }: { moments: Moment[]; title?: string }) {
  const rows = emotionInsights(moments);
  if (rows.length === 0) return null;
  const top = emotionHeadline(rows);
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
          const v = EMOTION_VERDICT[r.verdict];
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

const TYPE_LABEL: Record<string, string> = { Took: 'Taken', Avoided: 'Avoided', Watching: 'Watching', Thought: 'Thoughts' };

/** The feelings you tag most on each kind of Moment: builds up a picture of what sits behind taking, skipping and watching. */
export function FeelingsByType({ moments }: { moments: Moment[] }) {
  const rows = feelingsByType(moments);
  if (rows.length === 0) return null;
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Feelings by moment</h2>
          <p className="section-sub">The feelings you tag most often on each kind of Moment.</p>
        </div>
      </header>
      <div className="feelings-by-type">
        {rows.map((r) => {
          const max = r.feelings[0].count;
          return (
            <div key={r.type} className="feelings-by-type__col">
              <h3 className="feelings-by-type__head">
                {TYPE_LABEL[r.type]} <span className="muted small">{r.total} {r.total === 1 ? "moment" : "moments"}</span>
              </h3>
              <ul>
                {r.feelings.slice(0, 5).map((f) => (
                  <li key={f.emotion}>
                    <span>{f.emotion}</span>
                    <span className="feelings-by-type__bar" aria-hidden="true"><i style={{ width: `${(f.count / max) * 100}%` }} /></span>
                    <span className="num small">{f.count}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
