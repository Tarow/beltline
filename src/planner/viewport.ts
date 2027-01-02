import type { Point, Viewport } from '../types';

/** The same view zoomed to `k`, with the point `p` on screen staying where it is. */
export const zoomAround = (v: Viewport, k: number, p: Point): Viewport => ({
  k,
  x: p.x - ((p.x - v.x) * k) / v.k,
  y: p.y - ((p.y - v.y) * k) / v.k,
});

/** Where a place is once the map is zoomed by `k`, in map pixels. */
export const scaled = (p: Point, k: number): Point => ({ x: p.x * k, y: p.y * k });

/** What a wheel or a trackpad pinch, which arrives as a wheel with ctrl held, zooms by. */
export const wheelFactor = (e: WheelEvent) => Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));

/** The view after two fingers moved from one pair of points to another. */
export const pinch = (v: Viewport, before: Point[], now: Point[], clamp: (k: number) => number): Viewport => {
  const middle = ([a, b]: Point[]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const span = ([a, b]: Point[]) => Math.hypot(a.x - b.x, a.y - b.y) || 1;
  const from = middle(before);
  const to = middle(now);
  const zoomed = zoomAround(v, clamp((v.k * span(now)) / span(before)), from);
  return { ...zoomed, x: zoomed.x + to.x - from.x, y: zoomed.y + to.y - from.y };
};

/** The view that has all of these points in the middle, `minSpan` metres or more across. */
export const fitTo = (points: Point[], minSpan: number, middle: Point, zoomFor: (w: number, h: number) => number) => {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = zoomFor(Math.max(minSpan, x1 - x0), Math.max(minSpan, y1 - y0));
  return { k, x: middle.x - ((x0 + x1) / 2) * k, y: middle.y - ((y0 + y1) / 2) * k };
};

const GLIDE_MS = 420;
export const prefersNoMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Moves from one view to another. `show` gets each view on the way, and null at the end. Returns what stops it. */
export const glide = (from: Viewport, to: Viewport, show: (view: Viewport | null) => void) => {
  if (prefersNoMotion()) {
    show(null);
    return () => {};
  }
  const start = performance.now();
  const step = (time: number) => {
    const progress = Math.min(1, Math.max(0, (time - start) / GLIDE_MS));
    if (progress < 1) frame = requestAnimationFrame(step);
    show(progress === 1 ? null : between(from, to, 1 - Math.pow(1 - progress, 3)));
  };
  let frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
};

/** A view on the way from one to another. Moves in step with the zoom, so the target does not swing away on the way there. */
function between(from: Viewport, to: Viewport, eased: number): Viewport {
  const k = from.k * Math.pow(to.k / from.k, eased);
  const f = Math.abs(to.k - from.k) < 1e-6 ? eased : (1 / from.k - 1 / k) / (1 / from.k - 1 / to.k);
  const centreX = -from.x / from.k + f * (from.x / from.k - to.x / to.k);
  const centreY = -from.y / from.k + f * (from.y / from.k - to.y / to.k);
  return { k, x: -centreX * k, y: -centreY * k };
}

/** Tells the styles which part of the window is in sight. An on-screen keyboard covers the rest without resizing the page. */
export const followSight = (root: HTMLElement, signal: AbortSignal) => {
  const { visualViewport: seen } = window;
  if (!seen) return;
  const follow = () => {
    // Zoomed in with two fingers, less is seen, but nothing is covered.
    const isZoomed = seen.scale > 1.01;
    root.style.setProperty('--seen-top', isZoomed ? '0px' : `${seen.offsetTop}px`);
    root.style.setProperty('--seen-height', isZoomed ? '100%' : `${seen.height}px`);
  };
  seen.addEventListener('resize', follow, { signal });
  seen.addEventListener('scroll', follow, { signal });
  follow();
};

/** Where a pointer is inside an element, also when the page around it is scaled. */
export const pointerIn = (element: HTMLElement, e: MouseEvent): Point => {
  const box = element.getBoundingClientRect();
  const scale = box.width / element.clientWidth || 1;
  return { x: (e.clientX - box.left) / scale, y: (e.clientY - box.top) / scale };
};
