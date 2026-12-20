import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CLIP_SOURCES, clipTagOptions, recentClipTags, fmtLength, MAX_CLIP_SECONDS, pickMime, type Clip } from '../../domain/clips/clips';
import type { StandardTrade } from '../../domain/trades/types';
import { ClipStore, keepLocally, mediaUrl, uploadPending } from '../../sources/http/clips';
import { PageWindow } from '../../ui/PageWindow';
import { TagSearch } from '../../ui/TagSearch';
import { loadShelf, topicHomes, topicsFor } from '../../domain/lessons/collections';
import { ShareButton } from '../forecast/ForecastPanels';
import { fmtDate, Icon } from '../../ui/primitives';
import { ClipVideo } from './ClipVideo';

interface ClipsApi {
  store: ClipStore;
  clips: Clip[];
  /** Start a watching session (or, where the browser can't record the screen, add a video). */
  /** pageId: clips taken in this session also belong to that Lab page. */
  start: (pageId?: string) => void;
  addVideo: (pageId?: string) => void;
  open: (clip: Clip) => void;
  recording: boolean;
}
const ClipsContext = createContext<ClipsApi | null>(null);
export const useClips = () => useContext(ClipsContext);

const canRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && typeof MediaRecorder !== 'undefined';
const today = () => new Date().toLocaleDateString('en-CA');
const SOURCE_KEY = 'tradelens.clips.source';
const lastSource = () => {
  try {
    return localStorage.getItem(SOURCE_KEY);
  } catch {
    return null;
  }
};
const MAX_FILE = 60 * 1024 * 1024;

/** A still from about a second in, for cards; null if the browser can't decode it. */
async function stillOf(blob: Blob): Promise<{ poster: Blob | null; duration: number }> {
  const url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.src = url;
  try {
    await new Promise((ok, fail) => {
      v.onloadeddata = ok;
      v.onerror = fail;
      setTimeout(fail, 8000);
    });
    const duration = Number.isFinite(v.duration) ? v.duration : 0;
    v.currentTime = Math.min(1, duration ? duration / 2 : 1);
    await new Promise((ok) => {
      v.onseeked = ok;
      setTimeout(ok, 2000);
    });
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = Math.round((480 * (v.videoHeight || 270)) / (v.videoWidth || 480));
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    const poster = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.75));
    return { poster, duration };
  } catch {
    return { poster: null, duration: 0 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** picking: the browser's picker is open; choose: it needs another click (the Choose tab button). */
type Phase = 'off' | 'picking' | 'choose' | 'ready' | 'recording';

/** Clips for the whole app: the Clip button's watching session, the tagging sheet and the player. */
export function ClipsProvider({ store, trades, children }: { store: ClipStore; trades: () => Promise<StandardTrade[]>; children: ReactNode }) {
  const clips = useSyncExternalStore(
    (fn) => store.subscribe(fn),
    () => store.version,
  );
  const list = useMemo(() => store.list(), [clips]); // eslint-disable-line react-hooks/exhaustive-deps
  const [phase, setPhase] = useState<Phase>('off');
  const [elapsed, setElapsed] = useState(0);
  const [flash, setFlash] = useState<string | null>(null);
  const [pip, setPip] = useState<Window | null>(null);
  const [sheet, setSheet] = useState<string[] | null>(null);
  const [playing, setPlaying] = useState<Clip | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const session = useRef<string[]>([]);
  const file = useRef<HTMLInputElement>(null);
  const title = useRef(document.title);
  const pageFor = useRef<string | null>(null);

  // Videos still waiting in this browser go up when the app opens and when it's back online.
  useEffect(() => {
    void store.pull().then(() => uploadPending(store));
    const retry = () => void uploadPending(store);
    addEventListener('online', retry);
    return () => removeEventListener('online', retry);
  }, [store]);

  const saveTaken = async (video: Blob, duration: number, props: Clip['props'] = {}, name?: string, page = pageFor.current) => {
    const id = crypto.randomUUID();
    const { poster, duration: d } = await stillOf(video);
    await keepLocally({ id, video, poster }).catch(() => {});
    const n = session.current.length + 1;
    const ext = /mp4/.test(video.type) ? '.mp4' : /quicktime/.test(video.type) ? '.mov' : '.webm';
    store.save({ id, kind: 'video', title: name ?? `Clip ${n}`, note: '', tags: [], source: { label: lastSource() }, day: today(), media_id: null, poster_id: null, duration: Math.round(duration || d), page_id: page, props: { ...props, ext } });
    session.current.push(id);
    void uploadPending(store);
    return id;
  };

  const record = () => {
    const s = stream.current;
    if (!s) return;
    const mimeType = pickMime((t) => MediaRecorder.isTypeSupported(t));
    let r: MediaRecorder;
    try {
      r = new MediaRecorder(s, { mimeType: mimeType || undefined, videoBitsPerSecond: 550_000, audioBitsPerSecond: 64_000 });
    } catch {
      setError("This browser can't record the shared screen.");
      return;
    }
    const chunks: Blob[] = [];
    const t0 = Date.now();
    const page = pageFor.current; // read now: the session may end before this clip saves
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = () => {
      const secs = (Date.now() - t0) / 1000;
      const video = new Blob(chunks, { type: (r.mimeType || mimeType || 'video/webm').split(';')[0] });
      if (secs < 1 || !video.size) return;
      void saveTaken(video, secs, {}, undefined, page).then(() => {
        setFlash(`Saved · ${fmtLength(secs)}`);
        setTimeout(() => setFlash(null), 2500);
      });
    };
    r.start(1000);
    recorder.current = r;
    setElapsed(0);
    setPhase('recording');
  };

  const stopClip = () => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
    recorder.current = null;
    setPhase(stream.current ? 'ready' : 'off');
  };

  const end = () => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
    recorder.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setPhase('off');
    setPip((w) => (w?.close(), null));
    // The last clip saves a moment after it stops; then the sheet opens on everything from the session.
    // From a Lab page the clips simply land in the page; tag them there when you like.
    const inPage = !!pageFor.current;
    setTimeout(() => {
      if (session.current.length && !inPage) setSheet([...session.current]);
      session.current = [];
    }, 600);
  };

  const share = async () => {
    setError(null);
    setPhase('picking');
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 15 }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
        // Chrome: offer tabs first and the "Share tab audio" box; leave Tradelens itself out.
        selfBrowserSurface: 'exclude',
        systemAudio: 'include',
      } as DisplayMediaStreamOptions);
      stream.current = s;
      s.getVideoTracks()[0]?.addEventListener('ended', end); // the browser's own "Stop sharing"
      setPhase('ready');
      if (!s.getAudioTracks().length) setError('No sound: pick a Chrome or Edge tab and tick "Share tab audio" to record sound.');
    } catch (e) {
      // The picker needs a fresh click; inside the floating window that's the Choose button.
      if ((e as Error).name === 'NotAllowedError' && !pip) setPhase('off');
      else setPhase('choose');
    }
  };

  const start = async (pageId?: string) => {
    if (phase !== 'off') return;
    pageFor.current = pageId ?? null;
    if (!canRecord()) return file.current?.click();
    session.current = [];
    setPhase('picking');
    // Chrome and Edge: a small window that floats over the webinar, so there's no switching back to Tradelens.
    const dpip = (window as unknown as { documentPictureInPicture?: { requestWindow: (o: object) => Promise<Window> } }).documentPictureInPicture;
    if (dpip) {
      try {
        const w = await dpip.requestWindow({ width: 320, height: 96 });
        document.querySelectorAll('link[rel="stylesheet"], style').forEach((n) => w.document.head.append(n.cloneNode(true)));
        w.document.body.className = 'clip-pip-body';
        w.addEventListener('pagehide', end);
        setPip(w);
      } catch {
        /* no floating window: the controls sit in Tradelens */
      }
    }
    await share();
  };

  // The clock, the 2:00 stop and "● 0:42" in the tab title while recording.
  useEffect(() => {
    if (phase !== 'recording') {
      document.title = title.current;
      return;
    }
    const t0 = Date.now();
    const id = setInterval(() => {
      const s = (Date.now() - t0) / 1000;
      setElapsed(s);
      document.title = `● ${fmtLength(s)} Recording`;
      if (s >= MAX_CLIP_SECONDS) stopClip();
    }, 250);
    return () => clearInterval(id);
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // C starts a session, then clips and stops, unless you're typing or a window is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key.toLowerCase() !== 'c' || e.metaKey || e.ctrlKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || document.querySelector('.page-window')) return;
      e.preventDefault();
      if (phase === 'off') void start();
      else if (phase === 'ready') record();
      else if (phase === 'recording') stopClip();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const addFile = async (f: File | undefined) => {
    if (!f) return;
    if (!/^video\//.test(f.type)) return setError('Choose a video file (MP4, MOV or WebM).');
    if (f.size > MAX_FILE) return setError('Videos can be up to 60 MB. Trim it first, or record just the part you need.');
    setError(null);
    session.current = [];
    const { duration } = await stillOf(f);
    // shortcut: a long video is kept whole and only its 2 minutes play; re-encode in the browser if downloads should be trimmed too
    const long = duration > MAX_CLIP_SECONDS;
    const id = await saveTaken(f, long ? MAX_CLIP_SECONDS : duration, long ? { trim: [0, MAX_CLIP_SECONDS], full: duration } : {}, f.name.replace(/\.[^.]+$/, ''));
    session.current = [];
    setSheet([id]);
  };

  const api: ClipsApi = { store, clips: list, start: (pageId) => void start(pageId), addVideo: (pageId) => ((pageFor.current = pageId ?? null), file.current?.click()), open: setPlaying, recording: phase !== 'off' };
  const controls = phase !== 'off' && <SessionControls phase={phase} elapsed={elapsed} saved={session.current.length} flash={flash} error={error} onChoose={() => void share()} onClip={record} onStop={stopClip} onEnd={end} />;

  return (
    <ClipsContext.Provider value={api}>
      {children}
      <input ref={file} type="file" accept="video/*" hidden onChange={(e) => (void addFile(e.target.files?.[0]), (e.target.value = ''))} />
      {pip ? controls && createPortal(controls, pip.document.body) : controls && <div className="clip-bar">{controls}</div>}
      {phase === 'off' && error && (
        <p className="clip-bar clip-bar--note" role="alert">
          {error}{' '}
          <button className="link" onClick={() => setError(null)}>
            OK
          </button>
        </p>
      )}
      {sheet && <ClipSheet ids={sheet} store={store} trades={trades} onClose={() => setSheet(null)} />}
      {playing && <ClipPlayer clip={store.get(playing.id) ?? playing} store={store} trades={trades} onClose={() => setPlaying(null)} />}
    </ClipsContext.Provider>
  );
}

function SessionControls({ phase, elapsed, saved, flash, error, onChoose, onClip, onStop, onEnd }: { phase: Phase; elapsed: number; saved: number; flash: string | null; error: string | null; onChoose: () => void; onClip: () => void; onStop: () => void; onEnd: () => void }) {
  const warn = phase === 'recording' && elapsed >= MAX_CLIP_SECONDS - 15;
  return (
    <div className="clip-controls" role="group" aria-label="Clip">
      <div className="clip-controls__text" aria-live="polite">
        <span className="clip-controls__brand">Taurus</span>
        <span className="clip-controls__time">
          {phase === 'recording' ? `${fmtLength(elapsed)} / 2:00` : phase === 'picking' ? 'Pick the webinar tab' : phase === 'choose' ? 'Choose a tab' : (flash ?? (saved ? `${saved} saved` : 'Ready'))}
        </span>
      </div>
      {phase === 'picking' ? null : phase === 'choose' ? (
        <button className="btn btn--sm btn--primary" onClick={onChoose}>
          Choose tab
        </button>
      ) : phase === 'recording' ? (
        <button className={`btn btn--sm clip-rec is-on ${warn ? 'is-warn' : ''}`} onClick={onStop} aria-keyshortcuts="C">
          Stop
        </button>
      ) : (
        <button className="btn btn--sm clip-rec" onClick={onClip} aria-keyshortcuts="C">
          Clip
        </button>
      )}
      <button className="btn btn--sm" onClick={onEnd}>
        End
      </button>
      {error && <span className="clip-controls__error">{error}</span>}
    </div>
  );
}

/** Tags to offer: those already on clips, then setups, then the trade tags used most. */
function useTagOptions(store: ClipStore, trades: () => Promise<StandardTrade[]>) {
  const [all, setAll] = useState<StandardTrade[]>([]);
  useEffect(() => void trades().then(setAll), [trades]);
  return useMemo(() => clipTagOptions(all, store.list()), [all]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Title, tags and note of one clip, saved as you type. */
function ClipFields({ clip, store, options }: { clip: Clip; store: ClipStore; options: string[] }) {
  const edit = (change: Partial<Clip>) => store.save({ ...clip, ...change });
  // Only this clip's category's topics. shortcut: homes come from clips alone (pages aren't in reach here), pass the page store in if clip and page suggestions disagree.
  const shelf = loadShelf();
  const mine = (opts: string[]) => (shelf ? topicsFor(shelf, `clip:${clip.id}`, opts, topicHomes(shelf, store.list().map((c) => ({ key: `clip:${c.id}`, topics: c.tags })))) : opts);
  return (
    <div className="clip-sheet__fields">
      <input className="clip-sheet__title" aria-label="Title" value={clip.title} onChange={(e) => edit({ title: e.target.value })} />
      <span className="small muted">{fmtLength(clip.duration)}</span>
      {clip.props.trim && (
        <label className="small clip-sheet__trim">
          Starts at {fmtLength(clip.props.trim[0])}
          <input type="range" min={0} max={Math.max(0, Math.floor((clip.props.full ?? MAX_CLIP_SECONDS) - MAX_CLIP_SECONDS))} step={1} value={clip.props.trim[0]} onChange={(e) => edit({ props: { ...clip.props, trim: [Number(e.target.value), Number(e.target.value) + MAX_CLIP_SECONDS] } })} />
        </label>
      )}
      <TagSearch label="Topics" options={mine(options)} recent={mine(recentClipTags(store.list()))} value={clip.tags} onChange={(tags) => edit({ tags })} />
      <input className="input clip-sheet__note" aria-label="Note" placeholder="Why is this worth remembering?" value={clip.note} onChange={(e) => edit({ note: e.target.value })} />
    </div>
  );
}

/** Sends every edit now and says plainly where it stands, so you don't have to reopen the clip to check. */
function SaveClips({ clips, store, onSaved }: { clips: Clip[]; store: ClipStore; onSaved?: () => void }) {
  const [, bump] = useState(0);
  const [pressed, setPressed] = useState(false);
  useEffect(() => store.subscribe(() => bump((n) => n + 1)), [store]);
  const uploading = clips.some((c) => !c.media_id);
  const state = store.state;
  const label = !pressed ? 'Save' : state === 'saving' ? 'Saving…' : state === 'offline' ? 'Offline: saved here, sends when back online' : uploading ? 'Saved · video still uploading' : state === 'device' ? 'Saved on this device ✓' : 'Saved ✓';
  return (
    <button
      type="button"
      className={`btn ${pressed && state === 'saved' && !uploading ? '' : 'btn--primary'}`}
      aria-live="polite"
      onClick={async () => {
        setPressed(true);
        await store.push();
        bump((n) => n + 1);
        onSaved?.();
      }}
    >
      {label}
    </button>
  );
}

/** After a session (or an added video): tag everything in one go. Nothing is required; every change saves. */
function ClipSheet({ ids, store, trades, onClose }: { ids: string[]; store: ClipStore; trades: () => Promise<StandardTrade[]>; onClose: () => void }) {
  const [, bump] = useState(0);
  useEffect(() => store.subscribe(() => bump((n) => n + 1)), [store]);
  const rows = ids.map((id) => store.get(id)).filter((c): c is Clip => !!c);
  const options = useTagOptions(store, trades);
  const source = rows[0]?.source.label ?? '';
  const sources = [...new Set([...CLIP_SOURCES, ...store.list().map((c) => c.source.label ?? '').filter(Boolean)])];
  const edit = (c: Clip, change: Partial<Clip>) => store.save({ ...c, ...change });
  const setSource = (label: string) => {
    try {
      localStorage.setItem(SOURCE_KEY, label);
    } catch {
      /* remembered for this session only */
    }
    for (const c of rows) edit(c, { source: { label: label || null } });
  };
  if (!rows.length) return null;
  return (
    <PageWindow open title={rows.length === 1 ? 'New clip' : `${rows.length} clips from this session`} onClose={onClose}>
      <div className="clip-sheet">
        <label className="clip-sheet__source">
          <span className="small muted">Source</span>
          <input className="input" list="clip-sources" value={source} placeholder="e.g. Sunday breakdown" onChange={(e) => setSource(e.target.value)} />
          <datalist id="clip-sources">
            {sources.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        {rows.map((c) => (
          <div key={c.id} className="clip-sheet__row">
            <ClipVideo clip={c} className="clip-sheet__video" />
            <ClipFields clip={c} store={store} options={options} />
          </div>
        ))}
        <div className="clip-sheet__foot">
          <span className="small muted">Tags bring clips back in your reviews.</span>
          <SaveClips clips={rows} store={store} />
          <button className="btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </PageWindow>
  );
}

/** Share the clip on its own: a link that plays in Discord. Publishing again updates its title and note. */
function ClipShare({ clip }: { clip: Clip }) {
  const [shared, setShared] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/clip-share?id=${encodeURIComponent(clip.id)}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((b: { path?: string }) => live && setShared(!!b.path), () => live && setShared(false));
    return () => {
      live = false;
    };
  }, [clip.id]);
  const share = async (on: boolean) => {
    if (on && !clip.media_id) throw new Error('The video is still uploading. Try again in a moment.');
    const res = await fetch('/api/clip-share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: clip.id, on, ...(on && { clip: { title: clip.title, note: clip.note, media_id: clip.media_id, poster_id: clip.poster_id, ext: clip.props.ext } }) }) });
    const body = (await res.json().catch(() => ({}))) as { path?: string; error?: { message?: string } };
    if (!res.ok) throw new Error(body.error?.message ?? `Couldn't share (HTTP ${res.status}).`);
    return body;
  };
  return shared === null ? null : <ShareButton share={share} published={shared} what="clip (paste the link in Discord and it plays there)" />;
}

/** One clip: watch it, change its title, tags and note, download it for Discord, or delete it. */
function ClipPlayer({ clip, store, trades, onClose }: { clip: Clip; store: ClipStore; trades: () => Promise<StandardTrade[]>; onClose: () => void }) {
  const [sure, setSure] = useState(false);
  const options = useTagOptions(store, trades);
  return (
    <PageWindow open title={clip.title || 'Clip'} onClose={onClose}>
      <div className="clip-player">
        <ClipVideo clip={clip} autoPlay className="clip-player__video" />
        <p className="small muted">{[clip.source.label, fmtDate(clip.day)].filter(Boolean).join(' · ')}</p>
        <ClipFields clip={clip} store={store} options={options} />
        <div className="clip-player__acts">
          <SaveClips clips={[clip]} store={store} />
          <ClipShare clip={clip} />
          {clip.media_id && (
            <a className="btn btn--sm" href={mediaUrl(clip.media_id)} download={`${clip.title || 'clip'}${clip.props.ext ?? ''}`}>
              <Icon name="download" size={14} /> Download
            </a>
          )}
          {sure ? (
            <button
              className="btn btn--sm btn--danger"
              onClick={() => {
                store.remove(clip.id);
                onClose();
              }}
            >
              Delete for good
            </button>
          ) : (
            <button className="btn btn--sm" onClick={() => setSure(true)}>
              Delete
            </button>
          )}
        </div>
      </div>
    </PageWindow>
  );
}
