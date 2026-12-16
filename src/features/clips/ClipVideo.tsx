import { useEffect, useRef, useState } from 'react';
import type { Clip } from '../../domain/clips/clips';
import { localVideo, mediaUrl } from '../../sources/http/clips';

/** Where a clip plays from: the site once uploaded, else the copy waiting in this browser. */
export function useClipSrc(clip: Clip, which: 'video' | 'poster' = 'video'): string | null {
  const id = which === 'video' ? clip.media_id : clip.poster_id;
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => {
    if (id) return;
    let url: string | null = null;
    let live = true;
    localVideo(clip.id)
      .then((p) => {
        const blob = which === 'video' ? p?.video : p?.poster;
        if (live && blob) setLocal((url = URL.createObjectURL(blob)));
      })
      .catch(() => {});
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [clip.id, id, which]);
  return id ? mediaUrl(id) : local;
}

/** The clip's video. An added video longer than a clip plays only its trimmed part. */
export function ClipVideo({ clip, autoPlay, className }: { clip: Clip; autoPlay?: boolean; className?: string }) {
  const src = useClipSrc(clip);
  const poster = useClipSrc(clip, 'poster');
  const ref = useRef<HTMLVideoElement>(null);
  const trim = clip.props.trim;
  if (!src) return <div className={`clip-video clip-video--missing ${className ?? ''}`}>This clip's video is on the device it was recorded on.</div>;
  return (
    <video
      ref={ref}
      className={`clip-video ${className ?? ''}`}
      src={src}
      poster={poster ?? undefined}
      controls
      playsInline
      autoPlay={autoPlay}
      preload="metadata"
      onLoadedMetadata={(e) => {
        const v = e.currentTarget;
        // Browser recordings (WebM) don't say how long they are: jumping to the end makes the browser work it out.
        if (v.duration === Infinity) {
          v.currentTime = 1e9;
          v.addEventListener('durationchange', () => (v.currentTime = trim?.[0] ?? 0), { once: true });
        } else if (trim) v.currentTime = trim[0];
      }}
      onTimeUpdate={(e) => {
        const v = e.currentTarget;
        if (trim && v.currentTime > trim[1]) {
          v.pause();
          v.currentTime = trim[0];
        }
      }}
    />
  );
}

/** The poster (a still from the clip), or a plain tile while there isn't one. */
export function ClipPoster({ clip }: { clip: Clip }) {
  const src = useClipSrc(clip, 'poster');
  return src ? <img className="clip-poster" src={src} alt="" loading="lazy" /> : <span className="clip-poster clip-poster--blank" aria-hidden="true" />;
}
