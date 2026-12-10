import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

type Rect = { x: number; y: number; w: number; h: number };
const KEY = 'tradelens.window.v1';
const MIN = { w: 380, h: 320 };
const DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const;
/** Stacking order shared by every open window: the last one opened or clicked is on top. */
let top = 60;

/** One bar at the bottom holding the tabs of hidden windows, side by side. */
const dock = () => {
  let d = document.getElementById('page-window-dock');
  if (!d) {
    d = document.createElement('div');
    d.id = 'page-window-dock';
    d.className = 'page-window__dock';
    document.body.append(d);
  }
  return d;
};

const loadRect = (): Rect | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
};
const saveRect = (r: Rect) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(r));
  } catch {
    /* private mode: the window just opens at its default place next time */
  }
};

/** Keep at least the title bar on screen and the window no bigger than the screen. */
export function fitRect(r: Rect, vw: number, vh: number): Rect {
  const w = Math.min(Math.max(r.w, MIN.w), vw - 16);
  const h = Math.min(Math.max(r.h, MIN.h), vh - 16);
  return { w, h, x: Math.min(Math.max(r.x, 80 - w), vw - 80), y: Math.min(Math.max(r.y, 0), vh - 46) };
}

const defaultRect = (): Rect => {
  const w = Math.min(600, innerWidth - 32);
  const h = Math.min(680, innerHeight - 32);
  return { w, h, x: Math.max(16, innerWidth - w - 48), y: Math.max(16, Math.min(72, innerHeight - h - 16)) };
};

/**
 * A page that floats over the app like a note in Apple Notes: drag the title bar to move it,
 * pull an edge or corner to size it. Red closes, amber hides it to a tab at the bottom, green fills
 * the screen. Size and place are remembered. On phones it's a sheet from the bottom.
 */
export function PageWindow({
  open,
  title,
  status,
  onClose,
  tools,
  reveal,
  children,
}: {
  open: boolean;
  title: ReactNode;
  /** Short text after the title, e.g. "Saved". */
  status?: ReactNode;
  onClose: () => void;
  /** Buttons on the right of the title bar. */
  tools?: ReactNode;
  /** Changes each time the window's button is pressed again, to bring it back from hidden. */
  reveal?: number;
  children: ReactNode;
}) {
  const [rect, setRect] = useState<Rect>(() => fitRect(loadRect() ?? defaultRect(), innerWidth, innerHeight));
  const [prev, setPrev] = useState<Rect | null>(null);
  const [hidden, setHidden] = useState(false);
  const [moving, setMoving] = useState(false);
  const [z, setZ] = useState(top);
  const rectRef = useRef(rect);
  rectRef.current = rect;
  const ref = useRef<HTMLElement>(null);
  const front = () => z !== top && setZ(++top);

  // Open on top, stepped down and right from any windows already open so none hides another.
  useEffect(() => {
    if (!open) return;
    const others = document.querySelectorAll('.page-window').length - 1; // minus this one
    const r = loadRect() ?? defaultRect();
    setRect(fitRect({ ...r, x: r.x - 28 * others, y: r.y + 28 * others }, innerWidth, innerHeight));
    setPrev(null);
    setHidden(false);
    setZ(++top);
  }, [open]);

  useEffect(() => {
    if (!open || !reveal) return;
    setHidden(false);
    setZ(++top);
  }, [reveal]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || hidden) return;
    // Escape closes only the front window.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const shown = [...document.querySelectorAll<HTMLElement>('.page-window:not([hidden])')];
      if (shown.sort((a, b) => +a.style.zIndex - +b.style.zIndex).pop() === ref.current) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, hidden, onClose]);

  if (!open) return null;

  const maximise = () => {
    if (prev) {
      setRect(prev);
      setPrev(null);
    } else {
      setPrev(rect);
      setRect({ x: 8, y: 8, w: innerWidth - 16, h: innerHeight - 16 });
    }
  };

  const drag = (e: ReactPointerEvent, dir: string) => {
    if (e.button !== 0 || matchMedia('(max-width: 640px)').matches || (e.target as HTMLElement).closest('button, input, a')) return;
    e.preventDefault();
    const start = rectRef.current;
    const x0 = e.clientX;
    const y0 = e.clientY;
    setMoving(true);
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      const r = { ...start };
      if (!dir) {
        r.x += dx;
        r.y += dy;
      }
      if (dir.includes('e')) r.w = Math.max(MIN.w, start.w + dx);
      if (dir.includes('s')) r.h = Math.max(MIN.h, start.h + dy);
      if (dir.includes('w')) (r.w = Math.max(MIN.w, start.w - dx)), (r.x = start.x + start.w - r.w);
      if (dir.includes('n')) (r.h = Math.max(MIN.h, start.h - dy)), (r.y = start.y + start.h - r.h);
      setRect(fitRect(r, innerWidth, innerHeight));
      setPrev(null);
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      setMoving(false);
      saveRect(rectRef.current);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };

  const close = () => {
    if (!prev) saveRect(rect);
    onClose();
  };

  return (
    <>
      {/* Phones only (CSS): dims the page behind; a tap hides the window to its tab, so nothing is lost. */}
      {!hidden && <div className="page-window__scrim" style={{ zIndex: z * 2 - 1 }} onClick={() => setHidden(true)} aria-hidden="true" />}
      <section
        ref={ref}
        onPointerDownCapture={front}
        className={`page-window ${prev ? 'is-max' : ''} ${moving ? 'is-moving' : ''}`}
        hidden={hidden}
        role="dialog"
        aria-label={typeof title === 'string' ? title : 'Page'}
        style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: z * 2 }}
      >
        <header className="page-window__bar" onPointerDown={(e) => drag(e, '')} onDoubleClick={(e) => !(e.target as HTMLElement).closest('button') && maximise()}>
          <span className="page-window__lights">
            <button type="button" className="page-window__light page-window__light--close" onClick={close} aria-label="Close">
              <svg viewBox="0 0 10 10"><path d="M2.5 2.5l5 5M7.5 2.5l-5 5" /></svg>
            </button>
            <button type="button" className="page-window__light page-window__light--hide" onClick={() => setHidden(true)} aria-label="Hide">
              <svg viewBox="0 0 10 10"><path d="M2 5h6" /></svg>
            </button>
            <button type="button" className="page-window__light page-window__light--max" onClick={maximise} aria-label={prev ? 'Restore size' : 'Fill the screen'}>
              <svg viewBox="0 0 10 10"><path d="M3 2h5v5M7 8H2V3" /></svg>
            </button>
          </span>
          <span className="page-window__title">{title}</span>
          {status && <span className="page-window__status">{status}</span>}
          <span className="page-window__tools">{tools}</span>
        </header>
        <div className="page-window__body">{children}</div>
        {DIRS.map((d) => (
          <span key={d} className={`page-window__grip page-window__grip--${d}`} onPointerDown={(e) => drag(e, d)} aria-hidden="true" />
        ))}
      </section>
      {hidden &&
        createPortal(
          <button type="button" className="page-window__tab" onClick={() => (setHidden(false), setZ(++top))}>
            {title}
          </button>,
          dock(),
        )}
    </>
  );
}
