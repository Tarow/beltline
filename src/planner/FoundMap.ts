import type { Point, Viewport } from '../types';
import { DRAG_THRESHOLD, keepUnscrolled } from './StageController';
import type { FoundView } from './state';
import { TerrainCanvas } from './TerrainCanvas';
import { glide, pinch, pointerIn, wheelFactor, zoomAround } from './viewport';

/** What is on screen right now. The view model updates this on every redraw. */
interface FoundFrame {
  view: Viewport;
  middle: Point;
  clamp: (k: number) => number;
  /** Every factory in the save. */
  all: () => Viewport;
  /** The factory whose details are open, with its nodes. */
  home: () => Viewport;
}

/** Moving around the small map of what a save has. Nothing on it can be moved. */
export class FoundMap {
  frame: FoundFrame | null = null;
  readonly terrain = new TerrainCanvas();
  private detach: (() => void) | null = null;
  private stopMotion: (() => void) | null = null;

  /** @param look keeps a view: one that refits when the window changes, or this exact one */
  constructor(private readonly look: (view: FoundView) => void) {}

  readonly ref = (element: HTMLElement | null) => {
    this.detach?.();
    this.detach = element && this.listen(element);
  };

  showAll() {
    this.glideTo(() => this.frame!.all(), 'all');
  }
  showHome() {
    this.glideTo(() => this.frame!.home(), null);
  }
  zoom(factor: number) {
    const { view, clamp, middle } = this.frame!;
    const to = zoomAround(view, clamp(view.k * factor), middle);
    this.glideTo(() => to, to);
  }
  /** Once the change before it is on screen, because that can decide where to go. */
  private glideTo(target: () => Viewport, keep: FoundView) {
    this.stopGliding();
    const waiting = requestAnimationFrame(() => {
      if (this.frame) this.stopMotion = glide(this.frame.view, target(), (view) => this.look(view ?? keep));
    });
    this.stopMotion = () => cancelAnimationFrame(waiting);
  }
  private stopGliding() {
    this.stopMotion?.();
    this.stopMotion = null;
  }

  private listen(element: HTMLElement) {
    const viewNow = () => this.frame!.view;
    const pointers = new Map<number, Point>();
    let start: { view: Viewport; points: Point[] } = { view: viewNow(), points: [] };
    let moved = false;
    const restart = () => (start = { view: viewNow(), points: [...pointers.values()] });

    const down = (e: PointerEvent) => {
      if (e.button) return;
      this.stopGliding();
      pointers.set(e.pointerId, pointerIn(element, e));
      restart();
      if (pointers.size === 1) moved = false;
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, pointerIn(element, e));
      const now = [...pointers.values()];
      const { view, points } = start;
      const dx = now[0].x - points[0].x;
      const dy = now[0].y - points[0].y;
      if (now.length === 1 && !moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      moved = true;
      this.look(
        now.length > 1 ? pinch(view, points, now, this.frame!.clamp) : { ...view, x: view.x + dx, y: view.y + dy },
      );
    };
    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      restart();
      // The click that ends a drag comes right after this. Later ones are real.
      if (!pointers.size) setTimeout(() => (moved = false), 0);
    };
    const click = (e: MouseEvent) => {
      // Clicks from the keyboard have no detail.
      if (moved && e.detail) e.stopPropagation();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.stopGliding();
      const view = viewNow();
      this.look(zoomAround(view, this.frame!.clamp(view.k * wheelFactor(e)), pointerIn(element, e)));
    };

    const listeners = new AbortController();
    const { signal } = listeners;
    element.addEventListener('pointerdown', down, { signal });
    window.addEventListener('pointermove', move, { signal });
    window.addEventListener('pointerup', up, { signal });
    window.addEventListener('pointercancel', up, { signal });
    element.addEventListener('click', click, { signal, capture: true });
    element.addEventListener('wheel', wheel, { signal, passive: false });
    keepUnscrolled(element, signal);
    return () => {
      listeners.abort();
      this.stopGliding();
    };
  }
}
