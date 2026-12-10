import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './primitives';

/** Stacking order shared by every open page: the last one opened is on top. */
let top = 60;

/**
 * A page docked to the right of the app, so the dashboard stays in view while you write. Expand
 * widens it to the whole screen; × or Escape closes it. On phones it's a sheet from the bottom.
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
  const [z, setZ] = useState(top);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    setBig(false);
    setZ(++top);
  }, [open]);

  useEffect(() => {
    if (open && reveal) setZ(++top);
  }, [reveal]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    // Escape closes only the front page.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const shown = [...document.querySelectorAll<HTMLElement>('.page-window')];
      if (shown.sort((a, b) => +a.style.zIndex - +b.style.zIndex).pop() === ref.current) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      {/* Phones only (CSS): dims the page behind; a tap closes, as × does. */}
      <div className="page-window__scrim" style={{ zIndex: z * 2 - 1 }} onClick={onClose} aria-hidden="true" />
      <section ref={ref} className={`page-window ${big ? 'is-max' : ''}`} role="dialog" aria-label={typeof title === 'string' ? title : 'Page'} style={{ zIndex: z * 2 }}>
        <header className="page-window__bar">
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
        <div className="page-window__body">{children}</div>
      </section>
    </>
  );
}
