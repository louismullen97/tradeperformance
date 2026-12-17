import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { Icon } from './primitives';

/** Stacking order shared by every open page: the last one opened is on top. */
let top = 60;
const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

type Size = { w: number; h: number };
const SIZE_KEY = 'tradelens.page.v1';
const MIN: Size = { w: 420, h: 360 };
const clamp = (n: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(n, hi)));
/** The page stays centred, so a corner dragged to (x, y) sets the size to twice its distance from the middle. */
export const sizeFromCorner = (x: number, y: number, vw: number, vh: number): Size => ({
  w: clamp(2 * Math.abs(x - vw / 2), MIN.w, vw - 16),
  h: clamp(2 * Math.abs(y - vh / 2), MIN.h, vh - 16),
});
const savedSize = (): Size | null => {
  try {
    const s = JSON.parse(localStorage.getItem(SIZE_KEY) ?? 'null');
    return s && s.w > 0 && s.h > 0 ? s : null;
  } catch {
    return null;
  }
};

/**
 * A page centred over the dimmed app, one thing at a time. Drag a corner to size it; expand fills the
 * screen; ×, Escape or a click on the dimmed app closes it. On phones it's a sheet from the bottom.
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
  /** Changes each time the page's button is pressed again, to bring it to the front. */
  reveal?: number;
  children: ReactNode;
}) {
  const [big, setBig] = useState(false);
  const [size, setSize] = useState<Size | null>(savedSize);
  const [resizing, setResizing] = useState(false);
  // Moved by its title bar, from the centre of the screen; every opening starts centred.
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [z, setZ] = useState(top);
  const ref = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setBig(false);
    setPos({ x: 0, y: 0 });
    setZ(++top);
  }, [open]);

  // Back closes the page: each open page adds a history entry and closes when it's popped.
  const id = useRef(Math.random().toString(36).slice(2));
  const popLater = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!open) return;
    clearTimeout(popLater.current);
    const mine = () => (history.state as { pageWindow?: string } | null)?.pageWindow === id.current;
    if (!mine()) history.pushState({ pageWindow: id.current }, '');
    const onPop = () => !mine() && onCloseRef.current();
    addEventListener('popstate', onPop);
    return () => {
      removeEventListener('popstate', onPop);
      // Deferred, so React's dev remount (which re-runs this at once) doesn't step back.
      popLater.current = setTimeout(() => mine() && history.back());
    };
  }, [open]);

  useEffect(() => {
    if (open && reveal) setZ(++top);
  }, [reveal]); // eslint-disable-line react-hooks/exhaustive-deps

  // Focus moves into the page when it opens and back to what opened it when it closes.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const raf = requestAnimationFrame(() => {
      const el = ref.current;
      if (!el || el.contains(document.activeElement)) return;
      (el.querySelector<HTMLElement>('.page-window__body ' + FOCUSABLE) ?? el).focus();
    });
    return () => {
      cancelAnimationFrame(raf);
      if (opener?.isConnected) opener.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // Escape closes only the front page; Tab stays inside it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Tab') return;
      const shown = [...document.querySelectorAll<HTMLElement>('.page-window')];
      if (shown.sort((a, b) => +a.style.zIndex - +b.style.zIndex).pop() !== ref.current) return;
      if (e.key === 'Escape') return onClose();
      const all = [...ref.current!.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      const i = all.indexOf(document.activeElement as HTMLElement);
      const next = e.shiftKey ? (i <= 0 ? all.at(-1) : null) : i === -1 || i === all.length - 1 ? all[0] : null;
      if (next) {
        e.preventDefault();
        next.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  // Drag any corner to size the page; it stays centred and remembers the size.
  const resize = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setBig(false);
    setResizing(true);
    let last = size;
    const move = (ev: globalThis.PointerEvent) => setSize((last = sizeFromCorner(ev.clientX - pos.x, ev.clientY - pos.y, innerWidth, innerHeight)));
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      setResizing(false);
      try {
        if (last) localStorage.setItem(SIZE_KEY, JSON.stringify(last));
      } catch {
        /* private mode: the page opens at its usual size next time */
      }
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };

  // Bigger screens: drag the title bar to move the page, keeping its bar on screen.
  const drag = (e: PointerEvent) => {
    if (e.button !== 0 || big || (e.target as HTMLElement).closest('button, a, input, select, textarea')) return;
    e.preventDefault();
    const x0 = e.clientX - pos.x;
    const y0 = e.clientY - pos.y;
    const clamp = (v: number, half: number, keep: number) => Math.max(-half + keep, Math.min(half - keep, v));
    const move = (ev: globalThis.PointerEvent) => setPos({ x: clamp(ev.clientX - x0, innerWidth / 2, 80), y: clamp(ev.clientY - y0, innerHeight / 2, 40) });
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };

  // Phones: drag the title bar down to put the sheet away.
  const swipe = (e: PointerEvent) => {
    const el = ref.current;
    if (el && !matchMedia('(max-width: 640px)').matches) return drag(e);
    if (!el || (e.target as HTMLElement).closest('button')) return;
    const y0 = e.clientY;
    el.style.transition = 'none';
    const move = (ev: globalThis.PointerEvent) => (el.style.transform = `translateY(${Math.max(0, ev.clientY - y0)}px)`);
    const up = (ev: globalThis.PointerEvent) => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      el.style.transition = '';
      el.style.transform = '';
      if (ev.type === 'pointerup' && ev.clientY - y0 > 90) onClose();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  };

  // Writing at the end of a box: the page glides down so the line you're on stays clear of the bottom.
  const follow = (e: FormEvent) => {
    const t = e.target as HTMLElement;
    const page = t.closest<HTMLElement>('.moment-page');
    if (!page || !(t instanceof HTMLTextAreaElement) || t.selectionEnd < t.value.length) return;
    const gap = page.getBoundingClientRect().bottom - t.getBoundingClientRect().bottom;
    if (gap < 140) page.scrollBy({ top: 140 - gap, behavior: 'instant' });
  };

  // A click on the empty page puts the cursor at the end of its writing, like a note.
  const writeHere = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    if (!t.matches('.moment-page__sheet')) return;
    const notes = [...t.querySelectorAll<HTMLTextAreaElement>('textarea.moment-page__text:not(.photos__note):not(:disabled)')].pop();
    if (!notes) return;
    notes.focus();
    notes.setSelectionRange(notes.value.length, notes.value.length);
  };

  return (
    <>
      {/* Dims the app behind; a click closes, as × does. */}
      <div className="page-window__scrim" style={{ zIndex: z * 2 - 1 }} onClick={onClose} aria-hidden="true" />
      <section
        ref={ref}
        className={`page-window ${big ? 'is-max' : ''} ${resizing ? 'is-resizing' : ''}`}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={typeof title === 'string' ? title : 'Page'}
        style={{ zIndex: z * 2, ...(size && ({ '--pw-w': `${size.w}px`, '--pw-h': `${size.h}px` } as CSSProperties)), ...({ '--pw-x': `${pos.x}px`, '--pw-y': `${pos.y}px` } as CSSProperties) }}
      >
        <header className="page-window__bar" onPointerDown={swipe}>
          <span className="page-window__title">{title}</span>
          {status && <span className="page-window__status">{status}</span>}
          <span className="page-window__tools">
            {tools}
            <button type="button" className="icon-btn page-window__max" onClick={() => setBig((b) => !b)} aria-label={big ? 'Restore size' : 'Expand'} aria-pressed={big}>
              <svg viewBox="0 0 14 14" aria-hidden="true">
                <path d={big ? 'M8 3v3h3M6 11V8H3M8 6l3.5-3.5M6 8l-3.5 3.5' : 'M8.5 2.5h3v3M5.5 11.5h-3v-3M11.5 2.5L8 6M2.5 11.5L6 8'} />
              </svg>
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
              <Icon name="x" size={14} />
            </button>
          </span>
        </header>
        <div className="page-window__body" onClick={writeHere} onInput={follow}>
          {children}
        </div>
        {(['nw', 'ne', 'sw', 'se'] as const).map((c) => (
          <span key={c} className={`page-window__corner page-window__corner--${c}`} onPointerDown={resize} aria-hidden="true" />
        ))}
      </section>
    </>
  );
}
