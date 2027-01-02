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
  feeds.forEach(({ from, to, isByTrain }) => {
    if (buildings[from].kind !== 'miner' || isByTrain) return;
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

/** Gaps this close to the widest one count as just as wide. */
const ABOUT_AS_WIDE = 0.9;

/**
 * Takes a group apart at its widest gap, the larger part first. Of several that are about as wide, it is the one that
 * leaves the most even parts. Miners go with what they feed. Null if there is only one machine.
 */
export function splitGroup(group: number[], buildings: SavedBuilding[], feeds: Feed[]): [number[], number[]] | null {
  const machines = group.filter((i) => buildings[i].kind !== 'miner');
  const body = machines.length ? machines : group;
  if (body.length < 2) return null;
  const away = (a: number, b: number) => Math.hypot(buildings[a].x - buildings[b].x, buildings[a].y - buildings[b].y);

  // The shortest way to connect them all. Each one is joined to one that came before it.
  const joined = [{ i: body[0], to: -1, gap: 0 }];
  const left = new Map(body.slice(1).map((i) => [i, { i, to: 0, gap: away(i, body[0]) }]));
  while (left.size) {
    const next = [...left.values()].reduce((a, b) => (b.gap < a.gap ? b : a));
    left.delete(next.i);
    const at = joined.push(next) - 1;
    left.forEach((other) => {
      const gap = away(other.i, next.i);
      if (gap < other.gap) Object.assign(other, { to: at, gap });
    });
  }
  /** How many hang on each one, itself included. */
  const sizes = joined.map(() => 1);
  for (let n = joined.length - 1; n > 0; n--) sizes[joined[n].to] += sizes[n];
  const widest = Math.max(...joined.map((j) => j.gap));
  const unevenness = (n: number) => Math.abs(body.length - 2 * sizes[n]);
  const cut = joined
    .map((_, n) => n)
    .filter((n) => n && joined[n].gap >= widest * ABOUT_AS_WIDE)
    .reduce((a, b) => (unevenness(b) < unevenness(a) ? b : a));
  const isCutOff: boolean[] = [];
  joined.forEach(({ to }, n) => (isCutOff[n] = n === cut || (n > 0 && isCutOff[to])));
  const sideOf = new Map(joined.map(({ i }, n) => [i, isCutOff[n]]));

  const nearestSide = (i: number, among: number[]) =>
    sideOf.get(among.reduce((a, b) => (away(i, b) < away(i, a) ? b : a)))!;
  const isPressurizer = (i: number) => buildings[i].machine === 'Resource Well Pressurizer';
  const others = group.filter((i) => !sideOf.has(i));
  others
    .filter((i) => !isPressurizer(i))
    .forEach((i) => {
      const fed = feeds.flatMap((f) => (f.from === i ? (sideOf.get(f.to) ?? []) : []));
      const toCutOff = fed.filter(Boolean).length;
      sideOf.set(i, toCutOff * 2 === fed.length ? nearestSide(i, body) : toCutOff * 2 > fed.length);
    });
  // It belongs to the extractors of its well.
  const extractors = group.filter((i) => buildings[i].machine === 'Resource Well Extractor');
  others.filter(isPressurizer).forEach((i) => sideOf.set(i, nearestSide(i, extractors.length ? extractors : body)));

  const [one, other] = [group.filter((i) => !sideOf.get(i)), group.filter((i) => sideOf.get(i))];
  return one.length < other.length ? [other, one] : [one, other];
}
