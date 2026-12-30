import type { Point } from '../types';
import { DRY_GROUND, NODES, NORTH, SPAN, WEST } from '../data/world';

/** Where a factory stands. With `auto`, the nearest free nodes are picked for it. */
export interface Site extends Point {
  auto: boolean;
}

const GRID_SIZE = 125;
const CELL = SPAN / GRID_SIZE;
/** Further out than this is open sea. */
const SHORE = 150;

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const formatDistance = (metres: number) =>
  metres < 995 ? `${Math.max(10, Math.round(metres / 10) * 10)} m` : `${(metres / 1000).toFixed(1)} km`;

/** The point this far away, in one of `steps` directions all around. */
export const pointAround = (p: Point, radius: number, step: number, steps: number): Point => ({
  x: Math.round(p.x + radius * Math.cos((step * 2 * Math.PI) / steps)),
  y: Math.round(p.y + radius * Math.sin((step * 2 * Math.PI) / steps)),
});

/** Whether a factory can stand here: on land, and not right at a shore or an edge. */
export const isDry = (p: Point) => {
  const column = Math.floor((p.x - WEST) / CELL);
  const row = Math.floor((p.y - NORTH) / CELL);
  if (column < 0 || column >= GRID_SIZE || row < 0 || row >= GRID_SIZE) return false;
  const i = row * GRID_SIZE + column;
  return ((parseInt(DRY_GROUND[i >> 2], 16) >> (3 - (i & 3))) & 1) === 1;
};

/** Dry ground close by, or the same point if there is none. */
export const nearbyLand = (p: Point): Point => {
  if (isDry(p)) return p;
  for (let radius = CELL; radius <= 600; radius += CELL)
    for (let step = 0; step < 16; step++) {
      const q = pointAround(p, radius, step, 16);
      if (isDry(q)) return q;
    }
  return p;
};

/** The closest dry ground, however far out at sea the point is. */
export const nearestLand = (p: Point): Point => {
  const near = nearbyLand(p);
  if (isDry(near)) return near;
  let best = p;
  let shortest = Infinity;
  for (let i = 0; i < GRID_SIZE * GRID_SIZE; i++) {
    const q = { x: WEST + ((i % GRID_SIZE) + 0.5) * CELL, y: NORTH + (Math.floor(i / GRID_SIZE) + 0.5) * CELL };
    const d = distance(p, q);
    if (d < shortest && isDry(q)) {
      best = q;
      shortest = d;
    }
  }
  return best;
};

/** Whether this is open sea, too far out for a factory. */
export const isAtSea = (p: Point) => distance(p, nearestLand(p)) > SHORE;

const clamp = (v: number, low: number, high: number) => Math.round(Math.max(low, Math.min(high, v)));
/** The same point, moved to the edge if it is off the map. */
export const keepOnMap = <T extends Point>(p: T): T => ({
  ...p,
  x: clamp(p.x, WEST, WEST + SPAN),
  y: clamp(p.y, NORTH, NORTH + SPAN),
});

/** "North west", "Centre". */
export const regionName = ({ x, y }: Point) => {
  const vertical = y < -1150 ? 'North' : y > 850 ? 'South' : '';
  const horizontal = x < -900 ? 'west' : x > 1500 ? 'east' : '';
  if (!vertical && !horizontal) return 'Centre';
  const name = [vertical, horizontal].filter(Boolean).join(' ');
  return name[0].toUpperCase() + name.slice(1);
};

/** Reads a stored place, or null if there is none that makes sense. */
export const cleanSite = (site: unknown): Site | null => {
  const { x, y, auto } = (site ?? {}) as Record<string, unknown>;
  const valid = [x, y].every((n) => Number.isFinite(n) && Math.abs(n as number) < 1e5);
  return valid ? { ...keepOnMap({ x: x as number, y: y as number }), auto: auto !== false } : null;
};
export const cleanNodes = (nodes: unknown): number[] => {
  const isNode = (i: unknown): i is number => Number.isInteger(i) && !!NODES[i as number];
  return Array.isArray(nodes) ? [...new Set<unknown>(nodes)].filter(isNode) : [];
};
