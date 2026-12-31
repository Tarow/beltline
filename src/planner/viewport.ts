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
