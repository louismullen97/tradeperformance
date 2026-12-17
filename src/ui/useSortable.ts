import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

interface Drag {
  id: string;
  from: number;
  to: number;
  dy: number;
  /** How far the others move to make room: the dragged row's height plus the gap. */
  step: number;
  /** The `data-drop` target outside the list under the pointer, if any. */
  over: string | null;
}

/**
 * Drag rows by a handle: the row lifts and follows the pointer while the others part to make room.
 * Rows are the list's direct children with `data-sort={id}`, in the same order as `ids`. Dropping on an element
 * with `data-drop` outside the list calls `onDrop` instead. Mouse, touch and pen alike; arrow keys on the handle.
 */
export function useSortable(ids: string[], { onMove, onDrop }: { onMove?: (id: string, before: string | null) => void; onDrop?: (id: string, target: string) => void }) {
  const box = useRef<HTMLElement | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const live = useRef<{ startY: number; rects: DOMRect[]; drag: Drag } | null>(null);
  const latest = useRef({ ids, onMove, onDrop });
  latest.current = { ids, onMove, onDrop };

  const start = (id: string) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const rows = [...(box.current?.querySelectorAll<HTMLElement>(':scope > [data-sort]') ?? [])];
    const rects = rows.map((r) => r.getBoundingClientRect());
    const from = rows.findIndex((r) => r.dataset.sort === id);
    if (from < 0) return;
    e.preventDefault();
    const step = rects[from + 1] ? rects[from + 1].top - rects[from].top : rects[from - 1] ? rects[from].top - rects[from - 1].top : rects[from].height;
    const d: Drag = { id, from, to: from, dy: 0, step, over: null };
    live.current = { startY: e.clientY, rects, drag: d };
    setDrag(d);
  };

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const target = (e: PointerEvent) => {
      const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-drop]');
      return hit && !box.current?.contains(hit) ? (hit.dataset.drop ?? null) : null;
    };
    const move = (e: PointerEvent) => {
      const l = live.current;
      if (!l) return;
      const dy = e.clientY - l.startY;
      const r = l.rects[l.drag.from];
      const mid = r.top + r.height / 2 + dy;
      const to = latest.current.onMove ? l.rects.filter((x, i) => i !== l.drag.from && x.top + x.height / 2 < mid).length : l.drag.from;
      l.drag = { ...l.drag, dy, to, over: latest.current.onDrop ? target(e) : null };
      setDrag(l.drag);
    };
    const end = (e: PointerEvent, commit: boolean) => {
      const l = live.current;
      live.current = null;
      setDrag(null);
      if (!l || !commit) return;
      const { ids: list, onMove: reorder, onDrop: dropOn } = latest.current;
      const over = target(e);
      if (over && dropOn) return dropOn(l.drag.id, over);
      if (l.drag.to !== l.drag.from && reorder) {
        const rest = list.filter((i) => i !== l.drag.id);
        reorder(l.drag.id, rest[l.drag.to] ?? null);
      }
    };
    const up = (e: PointerEvent) => end(e, true);
    const cancel = (e: PointerEvent) => end(e, false);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    return () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
    };
  }, [dragging]);

  /** Props for the row's handle. */
  const handle = (id: string) => ({
    onPointerDown: start(id),
    onKeyDown: (e: KeyboardEvent) => {
      if (!onMove || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      const i = ids.indexOf(id);
      if (e.key === 'ArrowUp' && i > 0) onMove(id, ids[i - 1]);
      if (e.key === 'ArrowDown' && i < ids.length - 1) onMove(id, ids[i + 2] ?? null);
    },
  });

  /** Style for a row: lifted while dragged, shifted to make room otherwise. */
  const style = (id: string): CSSProperties | undefined => {
    if (!drag) return undefined;
    if (id === drag.id) return { transform: `translateY(${drag.dy}px)`, position: 'relative', zIndex: 5, pointerEvents: 'none', boxShadow: '0 10px 28px rgba(0, 0, 0, 0.14), 0 2px 6px rgba(0, 0, 0, 0.08)', background: 'var(--surface)', borderRadius: 10 };
    const i = ids.indexOf(id);
    const { from, to, step } = drag;
    const shift = from < to && i > from && i <= to ? -step : to < from && i >= to && i < from ? step : 0;
    return { transform: `translateY(${shift}px)`, transition: 'transform 160ms ease' };
  };

  return { box, dragging: drag?.id ?? null, over: drag?.over ?? null, handle, style };
}
