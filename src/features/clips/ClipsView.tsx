import { useState } from 'react';
import { clipsForSetup, fmtLength, relatedClips, tagCounts, type Clip } from '../../domain/clips/clips';
import type { StandardTrade } from '../../domain/trades/types';
import { Icon } from '../../ui/primitives';
import { ClipPoster } from './ClipVideo';
import { useClips } from './ClipsProvider';

const UNTAGGED = '\u0000untagged';
const dayLabel = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function ClipCard({ clip, onOpen }: { clip: Clip; onOpen: () => void }) {
  return (
    <button className="clip-card" onClick={onOpen}>
      <span className="clip-card__thumb">
        <ClipPoster clip={clip} />
        <span className="clip-card__len">{fmtLength(clip.duration)}</span>
        {!clip.media_id && <span className="clip-card__local">On this device</span>}
      </span>
      <span className="clip-card__title strong">{clip.title || 'Clip'}</span>
      <span className="small muted">{[clip.source.label, dayLabel(clip.day)].filter(Boolean).join(' · ')}</span>
      {clip.tags.length > 0 && (
        <span className="clip-card__tags">
          {clip.tags.map((t) => (
            <span key={t} className="tag">
              {t}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

/** Lab › Knowledge › Clips: one search, one tag at a time (so the list can't end up empty by accident). */
export function ClipsView() {
  const api = useClips();
  const [tag, setTag] = useState<string | null>(null);
  const [q, setQ] = useState('');
  if (!api) return null;
  const { clips } = api;
  const untagged = clips.filter((c) => !c.tags.length).length;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = clips.filter(
    (c) =>
      (tag === null || (tag === UNTAGGED ? !c.tags.length : c.tags.includes(tag))) &&
      words.every((w) => [c.title, c.note, c.source.label ?? '', ...c.tags].join(' ').toLowerCase().includes(w)),
  );
  if (!clips.length)
    return (
      <div className="empty-state panel">
        <span className="empty-state__icon">
          <Icon name="video" size={20} />
        </span>
        <h2 className="section-title">Clip what you learn</h2>
        <p className="muted">Press C (or Clip, top right) while watching a breakdown, recap or webinar, and pick its tab. Each clip saves itself; tag them when you're done and they come back in your reviews.</p>
        <p className="small muted">For sound, watch in Chrome or Edge and tick "Share tab audio". Safari, the Zoom app and Discord downloads: add the video instead.</p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
          <button className="btn btn--primary" onClick={() => api.start()}>
            Start clipping
          </button>
          <button className="btn" onClick={() => api.addVideo()}>
            Add a video
          </button>
        </div>
      </div>
    );
  return (
    <section className="panel clips">
      <div className="clips__bar">
        <input className="input clips__search" type="search" placeholder="Search clips" aria-label="Search clips" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn--sm" onClick={() => api.addVideo()}>
          Add a video
        </button>
        <button className="btn btn--sm btn--primary" onClick={() => api.start()} disabled={api.recording}>
          <Icon name="video" size={14} /> Clip
        </button>
      </div>
      <div className="clips__tags" role="radiogroup" aria-label="Tag">
        <button role="radio" aria-checked={tag === null} className={`pill ${tag === null ? 'is-active' : ''}`} onClick={() => setTag(null)}>
          All · {clips.length}
        </button>
        {tagCounts(clips).map(({ tag: t, count }) => (
          <button key={t} role="radio" aria-checked={tag === t} className={`pill ${tag === t ? 'is-active' : ''}`} onClick={() => setTag(t)}>
            {t} · {count}
          </button>
        ))}
        {untagged > 0 && (
          <button role="radio" aria-checked={tag === UNTAGGED} className={`pill ${tag === UNTAGGED ? 'is-active' : ''}`} onClick={() => setTag(UNTAGGED)}>
            Untagged · {untagged}
          </button>
        )}
      </div>
      {shown.length ? (
        <div className="clips__grid">
          {shown.map((c) => (
            <ClipCard key={c.id} clip={c} onOpen={() => api.open(c)} />
          ))}
        </div>
      ) : (
        <p className="muted clips__none">Nothing matches. Try another word or tag.</p>
      )}
    </section>
  );
}

function ClipRows({ clips, max }: { clips: Clip[]; max: number }) {
  const api = useClips();
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="clip-rows">
        {(all ? clips : clips.slice(0, max)).map((c) => (
          <li key={c.id}>
            <button className="clip-row" onClick={() => api?.open(c)}>
              <span className="clip-row__thumb">
                <ClipPoster clip={c} />
              </span>
              <span>
                <span className="strong">{c.title || 'Clip'}</span>
                <span className="small muted"> · {[fmtLength(c.duration), c.source.label].filter(Boolean).join(' · ')}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!all && clips.length > max && (
        <button className="link small" onClick={() => setAll(true)}>
          View all {clips.length}
        </button>
      )}
    </>
  );
}

/** Weekly review: clips that match the trade's setup, mistakes or tags. Folded, and absent when nothing matches. */
export function RelatedClips({ trade }: { trade: StandardTrade }) {
  const api = useClips();
  const related = api ? relatedClips(trade, api.clips) : [];
  if (!related.length) return null;
  return (
    <details className="related-clips">
      <summary>
        <Icon name="video" size={14} /> Related clips · {related.length}
      </summary>
      <ClipRows clips={related} max={3} />
    </details>
  );
}

/** Trading plan › setup: clips tagged with it. */
export function SetupClips({ setup }: { setup: string }) {
  const api = useClips();
  const clips = api ? clipsForSetup(setup, api.clips) : [];
  if (!clips.length) return null;
  return (
    <section className="panel">
      <header className="panel__head">
        <div>
          <h2 className="section-title">Related knowledge · {clips.length}</h2>
          <p className="section-sub">Clips tagged {setup}.</p>
        </div>
      </header>
      <div className="panel__body">
        <ClipRows clips={clips} max={2} />
      </div>
    </section>
  );
}

/** A Lab page's own clips: record or add straight into the page; they show in Knowledge › Clips too. */
export function PageClips({ pageId, ensure }: { pageId: string; ensure: () => void }) {
  const api = useClips();
  if (!api) return null;
  const clips = api.clips.filter((c) => c.page_id === pageId);
  const go = (f: (id: string) => void) => () => (ensure(), f(pageId));
  return (
    <section className="page-clips" aria-label="Clips on this page">
      <div className="page-clips__head">
        <span className="small strong">
          <Icon name="video" size={14} /> Clips{clips.length ? ` · ${clips.length}` : ''}
        </span>
        <button className="btn btn--sm btn--ghost" onClick={go(api.addVideo)}>
          Add video
        </button>
        <button className="btn btn--sm btn--pill" onClick={go(api.start)} disabled={api.recording} title="Record clips from the webinar into this page">
          {api.recording ? 'Recording…' : 'Clip'}
        </button>
      </div>
      {clips.length > 0 && <ClipRows clips={clips} max={50} />}
    </section>
  );
}
