import type { Point } from '../types';

/** The pressurizer stands in the middle of its well. */
export const WELL_REACH = 200;

/** The pressurizer of an extractor, or the other way round. */
export function nearestOf<T extends Point>(at: Point, others: T[]): T | undefined {
  const away = (o: Point) => Math.hypot(o.x - at.x, o.y - at.y);
  return others.filter((o) => away(o) < WELL_REACH).sort((a, b) => away(a) - away(b))[0];
}
