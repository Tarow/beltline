import { CARD_HEIGHT, CARD_WIDTH, routeBelts, type RoutedBelt } from '../chart/layout';
import type { ItemId, Point, Viewport } from '../types';
import type { ViewContext } from './context';

export const DETAILS_WIDTH = 388;
/** Smaller than this, the cards can't be read. */
const READABLE_ZOOM = 0.78;

export interface Stage {
  view: Viewport;
  cards: Record<ItemId, Point>;
  isMoved: (id: ItemId) => boolean;
  belts: RoutedBelt[];
  height: number;
  /** The middle between the panels, as a CSS length. */
  centre: string;
  /** Where the panel with the details starts. */
  freeRight: number;
  /** The view that brings a card out from under the panels, or null if it is in sight. */
  reveal: (id: ItemId, right: number) => Viewport | null;
}

const boundsOf = (points: Point[]) => {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys) - CARD_HEIGHT / 2;
  return { x, y, width: Math.max(...xs) + CARD_WIDTH - x, height: Math.max(...ys) + CARD_HEIGHT / 2 - y };
};

/** Works out where everything on the flowchart is, and fits it in the space the panels leave free. */
export function arrangeStage(ctx: ViewContext): Stage {
  const { planner, state, solution, nodes, layout, width, height, narrow, detailsBeside, open } = ctx;
  const isMoved = (id: ItemId) => !!state.pos[id];
  const cards: Record<ItemId, Point> = {};
  solution.order.forEach((id) => {
    const { x, y } = state.pos[id] ?? layout.slots[id];
    cards[id] = { x, y };
  });
  const belts = routeBelts(layout.belts, (id) => cards[id], isMoved);

  const left = narrow ? 14 : 316;
  const right = width - (narrow ? 14 : 24);
  const top = narrow ? 14 : 24;
  // On a phone held sideways, some of the page has to stay in reach of a finger that scrolls.
  const stageHeight = narrow ? Math.max(180, Math.min(360, height - 120), height - 265) : height;
  const bottom = stageHeight - (narrow ? 68 : 70);
  const freeRight = open && detailsBeside ? width - DETAILS_WIDTH : width;

  const fit = (): Viewport => {
    const showAll = state.view === 'fit';
    const box = boundsOf(Object.values(cards));
    const k = Math.max(
      showAll ? 0.2 : READABLE_ZOOM,
      Math.min(1.12, (right - left) / box.width, (bottom - top) / box.height),
    );
    const isTooWide = box.width * k > right - left + 1;
    const isTooTall = box.height * k > bottom - top + 1;
    const x = (isTooWide ? right - box.width * k : left + (right - left - box.width * k) / 2) - box.x * k;
    if (!isTooTall || showAll) return { k, x, y: top + (bottom - top - box.height * k) / 2 - box.y * k };
    // When the whole chart would be too small to read, start at the finished products.
    const products = solution.order.filter((id) => nodes[id].goal);
    const productsY = products.reduce((sum, id) => sum + cards[id].y / products.length, 0);
    const lowest = bottom - (box.y + box.height) * k;
    return { k, x, y: Math.min(top - box.y * k, Math.max(lowest, (top + bottom) / 2 - productsY * k)) };
  };
  /** With details open, brings the part and everything connected to it into the free space, only as far as needed. */
  const makeRoom = (view: Viewport): Viewport => {
    if (!open || !detailsBeside) return view;
    const connected = Object.keys(cards).filter((id) => areConnected(belts, open, id));
    const xs = connected.map((id) => cards[id].x);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs) + CARD_WIDTH;
    const edge = freeRight - 24;
    if (view.x + x1 * view.k <= edge) return view;
    const k = Math.min(view.k, Math.max(0.6, (edge - left) / (x1 - x0)));
    const middle = stageHeight / 2;
    return { k, x: Math.max(edge - x1 * k, left - x0 * k), y: middle - ((middle - view.y) * k) / view.k };
  };
  const reveal = (view: Viewport, id: ItemId, rightEdge: number): Viewport | null => {
    if (narrow) return null;
    const x0 = view.x + cards[id].x * view.k;
    const x1 = x0 + CARD_WIDTH * view.k;
    const y0 = view.y + (cards[id].y - CARD_HEIGHT / 2) * view.k;
    const y1 = y0 + CARD_HEIGHT * view.k;
    const dx = x1 > rightEdge ? rightEdge - x1 : x0 < left ? left - x0 : 0;
    const dy = y1 > stageHeight - 20 ? stageHeight - 20 - y1 : y0 < 16 ? 16 - y0 : 0;
    return dx || dy ? { ...view, x: view.x + dx, y: view.y + dy } : null;
  };
  const arrange = () => {
    const view = makeRoom(fit());
    return (open && detailsBeside && reveal(view, open, freeRight - 20)) || view;
  };
  const view = state.view && state.view !== 'fit' ? state.view : arrange();

  planner.stage.frame = { view, cards, middle: { x: (left + freeRight - (width - right)) / 2, y: stageHeight / 2 } };
  return {
    view,
    cards,
    isMoved,
    belts,
    height: stageHeight,
    centre: narrow ? '50%' : `${(300 + freeRight) / 2}px`,
    freeRight,
    reveal: (id, rightEdge) => reveal(view, id, rightEdge),
  };
}

export const areConnected = (belts: RoutedBelt[], a: ItemId, b: ItemId) =>
  a === b || belts.some((p) => (p.from === a && p.to === b) || (p.from === b && p.to === a));
