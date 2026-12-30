import { GRID } from '../chart/layout';
import type { ItemId, Point, Viewport } from '../types';
import type { Planner } from './Planner';
import { pinch, pointerIn, wheelFactor, zoomAround } from './viewport';

/** A finger has to rest on a card this long to pick it up, so that a swipe still pans. */
const HOLD_MS = 280;
/** Moving less than this is still a click. */
export const DRAG_THRESHOLD = 5;
const clampZoom = (k: number) => Math.max(0.2, Math.min(1.8, k));
const snap = (n: number) => Math.round(n / GRID) * GRID;

/** What is on screen right now. The view model updates this on every redraw. */
export interface StageFrame {
  view: Viewport;
  /** The middle of the part that no panel covers. */
  middle: Point;
  /** Where each card is. */
  cards: Record<ItemId, Point>;
}

/** Moving around the flowchart: drag a card to move it, drag the background to pan, wheel or pinch to zoom. */
export class StageController {
  frame: StageFrame = { view: { k: 1, x: 0, y: 0 }, middle: { x: 0, y: 0 }, cards: {} };
  private detach: (() => void) | null = null;
  private wheelTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly planner: Planner) {}

  readonly ref = (stage: HTMLElement | null) => {
    this.detach?.();
    this.detach = stage && this.listen(stage);
  };

  zoom(factor: number, around = this.frame.middle, moving = false) {
    const { view } = this.frame;
    this.planner.setState({ view: zoomAround(view, clampZoom(view.k * factor), around), moving });
  }

  nudge(id: ItemId, dx: number, dy: number) {
    const { x, y } = this.frame.cards[id];
    const { pos } = this.planner.state;
    this.planner.nudge(id, {
      pos: { ...pos, [id]: { x: x + dx * GRID * 2, y: y + dy * GRID * 2 } },
      view: this.frame.view,
    });
  }

  private wheel(stage: HTMLElement, e: WheelEvent) {
    e.preventDefault();
    this.zoom(wheelFactor(e), pointerIn(stage, e), true);
    clearTimeout(this.wheelTimer);
    this.wheelTimer = setTimeout(() => this.planner.setState({ moving: false }), 120);
  }

  private listen(stage: HTMLElement) {
    const { planner } = this;
    const pointers = new Map<number, Point>();
    let start: { view: Viewport; points: Point[] } = { view: this.frame.view, points: [] };
    let moved = false;
    let card: { id: ItemId; at: Point; finish: ReturnType<Planner['beginDrag']> } | null = null;
    let holdTimer: ReturnType<typeof setTimeout> | undefined;
    const restart = () => (start = { view: this.frame.view, points: [...pointers.values()] });

    const dropCard = () => {
      if (card && planner.state.drag) card.finish({ drag: null });
      card = null;
    };

    const down = (e: PointerEvent) => {
      if (e.button) return;
      pointers.set(e.pointerId, pointerIn(stage, e));
      clearTimeout(holdTimer);
      // A second finger zooms from here on, so the card stays where it was carried to.
      dropCard();
      restart();
      if (pointers.size > 1) return;
      moved = false;
      const id = (e.target as Element).closest('[data-card]')?.getAttribute('data-card');
      if (!id || !this.frame.cards[id]) return;
      const grip = { id, at: this.frame.cards[id], finish: planner.beginDrag() };
      if (e.pointerType !== 'touch') {
        card = grip;
        return;
      }
      holdTimer = setTimeout(() => {
        if (moved || pointers.size !== 1) return;
        card = grip;
        moved = true;
        planner.setState({ drag: id, hover: id });
      }, HOLD_MS);
    };

    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, pointerIn(stage, e));
      const now = [...pointers.values()];
      const { view, points } = start;
      if (now.length > 1) {
        moved = true;
        planner.setState({ view: pinch(view, points, now, clampZoom), moving: true });
        return;
      }
      const dx = now[0].x - points[0].x;
      const dy = now[0].y - points[0].y;
      if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      clearTimeout(holdTimer);
      if (!moved) {
        moved = true;
        try {
          // Keeps the drag going outside the window.
          stage.setPointerCapture(e.pointerId);
        } catch {
          /* The pointer is gone already. */
        }
      }
      if (!card) {
        planner.setState({ view: { ...view, x: view.x + dx, y: view.y + dy }, moving: true, hover: null });
        return;
      }
      const to = { x: snap(card.at.x + dx / view.k), y: snap(card.at.y + dy / view.k) };
      planner.setState({ pos: { ...planner.state.pos, [card.id]: to }, drag: card.id, hover: card.id, view });
    };

    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      restart();
      clearTimeout(holdTimer);
      if (pointers.size) return;
      dropCard();
      if (planner.state.moving) planner.setState({ moving: false });
    };

    /** The click that ends a drag isn't meant for the card under it. */
    const click = (e: MouseEvent) => {
      if (!moved) return;
      e.stopPropagation();
      e.preventDefault();
      moved = false;
    };

    const listeners = new AbortController();
    const { signal } = listeners;
    stage.addEventListener('pointerdown', down, { signal });
    window.addEventListener('pointermove', move, { signal });
    window.addEventListener('pointerup', up, { signal });
    window.addEventListener('pointercancel', up, { signal });
    stage.addEventListener('click', click, { signal, capture: true });
    stage.addEventListener('wheel', (e) => this.wheel(stage, e), { signal, passive: false });
    keepUnscrolled(stage, signal);
    return () => {
      listeners.abort();
      clearTimeout(holdTimer);
      clearTimeout(this.wheelTimer);
    };
  }
}

/** Focus on something off screen would scroll the surface out of its frame. */
export const keepUnscrolled = (element: HTMLElement, signal: AbortSignal) =>
  element.addEventListener(
    'scroll',
    () => {
      element.scrollLeft = 0;
      element.scrollTop = 0;
    },
    { signal },
  );
