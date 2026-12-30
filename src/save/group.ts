import type { Feed, SavedBuilding } from './types';
import { nearestOf } from './wells';

/** Buildings closer than this belong to one factory, in metres. */
const NEAR = 60;

/** Groups of buildings where each has another one of its group nearby. */
function cluster(members: number[], buildings: SavedBuilding[], reach: number): number[][] {
  const cells = new Map<string, number[]>();
  const cellOf = (n: number) => Math.floor(n / reach);
  members.forEach((i) => {
    const key = `${cellOf(buildings[i].x)},${cellOf(buildings[i].y)}`;
    const cell = cells.get(key);
    if (cell) cell.push(i);
    else cells.set(key, [i]);
  });
  const left = new Set(members);
  const groups: number[][] = [];
  members.forEach((first) => {
    if (!left.delete(first)) return;
    const group = [first];
    for (let at = 0; at < group.length; at++) {
      const { x, y } = buildings[group[at]];
      for (let cx = cellOf(x) - 1; cx <= cellOf(x) + 1; cx++)
        for (let cy = cellOf(y) - 1; cy <= cellOf(y) + 1; cy++)
          cells.get(`${cx},${cy}`)?.forEach((i) => {
            if (left.has(i) && Math.hypot(buildings[i].x - x, buildings[i].y - y) < reach) {
              left.delete(i);
              group.push(i);
            }
          });
    }
    groups.push(group);
  });
  return groups;
}

/** Sorts what stands in a save into factories: by what stands together, with each miner at the factory it feeds. */
export function groupBuildings(buildings: SavedBuilding[], feeds: Feed[]): number[][] {
  const groups = cluster(
    buildings.map((_, i) => i),
    buildings,
    NEAR,
  );
  const groupOf: number[] = [];
  groups.forEach((group, g) => group.forEach((i) => (groupOf[i] = g)));
  const hasMachines = groups.map((group) => group.some((i) => buildings[i].kind !== 'miner'));
  const fed = new Map<number, Map<number, number>>();
  feeds.forEach(({ from, to, train }) => {
    if (buildings[from].kind !== 'miner' || train !== undefined) return;
    const counts = fed.get(from) ?? new Map<number, number>();
    counts.set(groupOf[to], (counts.get(groupOf[to]) ?? 0) + 1);
    fed.set(from, counts);
  });
  const moved = groupOf.slice();
  fed.forEach((counts, miner) => {
    // One that feeds its own factory as much as another stays where it is.
    const own = hasMachines[groupOf[miner]] ? (counts.get(groupOf[miner]) ?? 0) : 0;
    const [best, most] = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a));
    if (most > own) moved[miner] = best;
  });
  // Nothing comes out of a pressurizer itself, so it goes where the extractors of its well went.
  const extractors = buildings.flatMap((b, i) => (b.machine === 'Resource Well Extractor' ? [{ ...b, i }] : []));
  buildings.forEach((b, i) => {
    if (b.machine !== 'Resource Well Pressurizer' || hasMachines[groupOf[i]]) return;
    const nearest = nearestOf(b, extractors);
    if (nearest) moved[i] = moved[nearest.i];
  });
  return groups
    .map((_, g) => buildings.flatMap((_, i) => (moved[i] === g ? [i] : [])))
    .filter((group) => group.length)
    .sort((a, b) => b.length - a.length);
}
