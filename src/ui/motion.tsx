import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

/**
 * Small motion kit, no library: everything starts from where it is now, so a new change mid-animation
 * carries on from the current position instead of jumping (interruptible). Reduced motion turns it all off.
 */
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const MOTION_KEY = 'tradelens.motion';
const COUNT_KEY = 'tradelens.countUp';
const CELEBRATE_KEY = 'tradelens.celebrate';
/** Settings: all animations, and counting numbers up to a changed figure (both on unless turned off). */
export const motionOn = () => read(MOTION_KEY) !== 'off';
export const countUpOn = () => read(COUNT_KEY) !== 'off';
/** Settings: the reward for finishing a weekly review (animation and, on Android, a vibration). */
export const celebrateOn = () => read(CELEBRATE_KEY) !== 'off';
export function setMotionPref(key: 'motion' | 'countUp' | 'celebrate', on: boolean) {
  try {
    localStorage.setItem(key === 'motion' ? MOTION_KEY : key === 'countUp' ? COUNT_KEY : CELEBRATE_KEY, on ? 'on' : 'off');
  } catch {
    // Private mode: applies until the page is closed.
  }
  markMotion();
}
const systemReduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const reduced = () => systemReduced() || !motionOn();
/** CSS turns animations off under html[data-motion="off"]. */
const markMotion = () => {
  if (reduced()) document.documentElement.dataset.motion = 'off';
  else delete document.documentElement.dataset.motion;
};

/** Success pulse (ring + pop, green on buttons). Resolves when it has played, so a window can close after it. */
export function pulse(el?: Element | null): Promise<void> {
  if (!el || reduced()) return Promise.resolve();
  el.classList.remove('is-saved');
  void (el as HTMLElement).offsetWidth; // restart the animation if it's already playing
  el.classList.add('is-saved');
  return new Promise((done) => setTimeout(() => (el.classList.remove('is-saved'), done()), 650));
}

/** A short double buzz where the browser allows it (Android); iPhone Safari has no vibration for websites. */
export function buzz() {
  if (!celebrateOn() || systemReduced()) return;
  try {
    navigator.vibrate?.([40, 60, 80]);
  } catch {
    // Not allowed here (no user gesture yet, or an iframe): the animation still plays.
  }
}

/** Keep `el` where it is on screen while the layout above it changes (a card opening or closing). */
export function keepPlace(el: Element, change: () => void) {
  const before = el.getBoundingClientRect().top;
  change();
  requestAnimationFrame(() => {
    if (el.isConnected) scrollBy(0, el.getBoundingClientRect().top - before);
  });
}

const offsetOf = (el: HTMLElement) => {
  const t = getComputedStyle(el).translate;
  const [x = 0, y = 0] = t && t !== 'none' ? t.split(' ').map(parseFloat) : [];
  return { x, y };
};

/**
 * Children with `data-flip="<id>"` glide to their new place when `order` changes (sorted, filtered,
 * dragged): FLIP. Positions are relative to the container, so scrolling doesn't count. Other layout
 * changes (a card opening) just re-measure, so keepPlace can hold the page still.
 */
const FLIP_MAX = 100;

export function useFlip(ref: RefObject<HTMLElement | null>, order: string) {
  const last = useRef(new Map<string, { x: number; y: number }>());
  const lastOrder = useRef(order);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const items = box.querySelectorAll<HTMLElement>('[data-flip]');
    // Measuring every row forces a layout per row; past ~100 that costs more than the glide is worth.
    if (items.length > FLIP_MAX) return void last.current.clear();
    const origin = box.getBoundingClientRect();
    const next = new Map<string, { x: number; y: number }>();
    for (const el of items) {
      const id = el.dataset.flip!;
      // Where it is now, mid-glide included, before the old glide stops.
      const now = offsetOf(el);
      el.getAnimations().forEach((a) => a.id === 'flip' && a.cancel());
      const r = el.getBoundingClientRect();
      const at = { x: r.left - origin.left, y: r.top - origin.top };
      next.set(id, at);
      const was = last.current.get(id);
      if (!was || order === lastOrder.current || reduced()) continue;
      const dx = was.x + now.x - at.x;
      const dy = was.y + now.y - at.y;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: 320, easing: 'cubic-bezier(0.2, 0, 0, 1)', id: 'flip' });
    }
    last.current = next;
    lastOrder.current = order;
  });
}

/**
 * Moving to a later period slides the content in from the right, an earlier one from the left.
 * `ref` is the nav bar: what follows it slides, plus anything inside it marked `data-slide` (the label).
 */
export function useSlide(ref: RefObject<HTMLElement | null>, key: string) {
  const prev = useRef(key);
  useLayoutEffect(() => {
    const nav = ref.current;
    if (!nav || prev.current === key) return;
    const dir = key > prev.current ? 1 : -1;
    prev.current = key;
    if (reduced()) return;
    const targets: Element[] = [...nav.querySelectorAll('[data-slide]')];
    for (let n = nav.nextElementSibling; n; n = n.nextElementSibling) targets.push(n);
    for (const el of targets) {
      el.getAnimations().forEach((a) => a.id === 'slide' && a.cancel());
      el.animate([{ translate: `${dir * 28}px 0`, opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(0.2, 0, 0, 1)', id: 'slide' });
    }
  }, [ref, key]);
}

/** "+1.23R", "−4%", "1,250" → the parts around the number, so it can count without losing its look. */
export function parseFigure(text: string) {
  const m = /^([^\d+\-−]*)([+\-−]?)(\d[\d,]*(?:\.\d+)?)(.*)$/s.exec(text);
  if (!m) return null;
  const [, before, sign, digits, after] = m;
  const n = Number(digits.replace(/,/g, '')) * (sign === '-' || sign === '−' ? -1 : 1);
  return { n, decimals: digits.split('.')[1]?.length ?? 0, commas: digits.includes(','), plus: sign === '+', before, after };
}
export function formatLike(f: NonNullable<ReturnType<typeof parseFigure>>, n: number) {
  const abs = Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: f.decimals, maximumFractionDigits: f.decimals, useGrouping: f.commas });
  const zero = Number(abs.replace(/,/g, '')) === 0;
  return `${f.before}${n < 0 && !zero ? '−' : f.plus && !zero ? '+' : ''}${abs}${f.after}`;
}

const LAST_KEY = 'tradelens.countUp.last';
/** The figure each stat last showed (by page and label), so opening a page doesn't replay the count. */
export function lastFigure(id: string): number | undefined {
  try {
    return (JSON.parse(read(LAST_KEY) ?? '{}') as Record<string, number>)[id];
  } catch {
    return undefined;
  }
}
export function rememberFigure(id: string, n: number) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify({ ...(JSON.parse(read(LAST_KEY) ?? '{}') as Record<string, number>), [id]: n }));
  } catch {
    // Private mode: it just won't count next time.
  }
}

/**
 * Counts up (or down) to a figure that changed since this stat last showed it, e.g. after a trade closes.
 * The same figure as last time, or a first sighting, shows still. Anything that isn't a number shows as is.
 */
export function CountUp({ value, id }: { value: ReactNode; id?: string }) {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : null;
  const fig = text === null ? null : parseFigure(text);
  const ref = useRef<HTMLSpanElement>(null);
  const key = id && `${location.hash.split('?')[0]}|${id}`;
  const shown = useRef<number | undefined>(key ? lastFigure(key) : undefined);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !fig || text === null) return;
    // A text node React doesn't own: updating it every frame doesn't fight React or wake observers.
    const tn = (node.firstChild as Text | null) ?? node.appendChild(document.createTextNode(''));
    const from = shown.current;
    if (key) rememberFigure(key, fig.n);
    if (reduced() || from === undefined || from === fig.n) {
      shown.current = fig.n;
      tn.nodeValue = text;
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / 700);
      shown.current = from + (fig.n - from) * (1 - (1 - p) ** 3);
      tn.nodeValue = p < 1 ? formatLike(fig, shown.current) : text;
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!fig || !countUpOn()) return <>{value}</>;
  return <span ref={ref} aria-label={text!} />;
}

/**
 * Page-wide effects that need no wiring: a sliding indicator behind the chosen tab in every
 * segmented control and sub-nav, and buttons marked `data-magnetic` leaning towards the pointer.
 */
export function installMotion() {
  markMotion();
  let queued = 0;
  const place = () => {
    queued = 0;
    for (const c of document.querySelectorAll<HTMLElement>('.segmented, .subnav')) {
      const a = c.querySelector<HTMLElement>(':scope > .is-active, :scope > [aria-checked="true"]');
      if (!a) {
        c.removeAttribute('data-ind');
        continue;
      }
      const v = `${a.offsetLeft}px ${a.offsetTop}px ${a.offsetWidth}px ${a.offsetHeight}px`;
      if (c.dataset.indAt === v) continue;
      c.dataset.indAt = v;
      c.style.setProperty('--ind-x', `${a.offsetLeft}px`);
      c.style.setProperty('--ind-y', `${a.offsetTop}px`);
      c.style.setProperty('--ind-w', `${a.offsetWidth}px`);
      c.style.setProperty('--ind-h', `${a.offsetHeight}px`);
      // First placement jumps; after that it slides.
      if (!c.hasAttribute('data-ind')) {
        c.setAttribute('data-ind', 'new');
        requestAnimationFrame(() => c.setAttribute('data-ind', ''));
      }
    }
  };
  const later = () => (queued ||= requestAnimationFrame(place));
  new MutationObserver(later).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'aria-checked'] });
  addEventListener('resize', later);
  later();

  // Magnetic: within 70px a marked button leans up to a quarter of the way to the pointer.
  let raf = 0;
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || raf || reduced()) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      for (const el of document.querySelectorAll<HTMLElement>('[data-magnetic]')) {
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height / 2);
        const near = Math.abs(dx) < r.width / 2 + 70 && Math.abs(dy) < r.height / 2 + 70 && !(el as HTMLButtonElement).disabled;
        el.style.translate = near ? `${(dx * 0.25).toFixed(1)}px ${(dy * 0.35).toFixed(1)}px` : '';
      }
    });
  });
}
