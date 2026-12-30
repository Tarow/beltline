import { isRaw } from '../core/catalog';
import { keepOnMap, regionName } from '../map/terrain';
import { automaticName, MAX_NAME, newId } from '../plan/content';
import { productsOf } from '../game/running';
import type { ItemId } from '../types';
import type {
  Delivery,
  Game,
  GameFactory,
  GeneratorGroup,
  Link,
  MachineGroup,
  MinerGroup,
  Running,
} from '../game/types';
import { groupBuildings } from './group';
import { readRailway } from './railway';
import type { SavedBuilding, SavedGame } from './types';

/** Counts buildings that do the same at the same speed together. */
function gather<T extends { count: number; uptime?: number }>(
  buildings: SavedBuilding[],
  describe: (building: SavedBuilding) => Omit<T, 'count' | 'uptime'>,
): T[] {
  const groups = new Map<string, SavedBuilding[]>();
  buildings.forEach((b) => {
    const key = JSON.stringify(describe(b));
    const group = groups.get(key);
    if (group) group.push(b);
    else groups.set(key, [b]);
  });
  return [...groups.values()].map((members) => {
    const known = members.filter((b) => b.uptime !== null);
    const busy = known.reduce((sum, b) => sum + b.uptime!, 0) / known.length;
    const uptime = known.length ? { uptime: Math.round(busy * 1000) / 1000 } : {};
    return { ...describe(members[0]), count: members.length, ...uptime } as T;
  });
}

/** What stands in one group. */
function runningOf(buildings: SavedBuilding[]): Running {
  const of = (kind: SavedBuilding['kind']) => buildings.filter((b) => b.kind === kind);
  // Four digits are as fine as the game lets you set it.
  const clock = (b: SavedBuilding) => Math.round(b.clock * 1e6) / 1e6;
  return {
    groups: gather<MachineGroup>(of('machine'), (b) => ({
      recipe: b.recipe!,
      clock: clock(b),
      ...(b.boost ? { boost: b.boost } : {}),
    })),
    mining: gather<MinerGroup>(of('miner'), (b) => ({
      item: b.item!,
      machine: b.machine,
      clock: clock(b),
      ...(b.node === undefined ? {} : { node: b.node }),
    })),
    generators: gather<GeneratorGroup>(of('generator'), (b) => ({
      machine: b.machine,
      ...(b.fuel ? { fuel: b.fuel } : {}),
      clock: clock(b),
    })),
  };
}

/** What to call each factory: after what leaves it, and after where it stands if that is not enough. */
function nameAll(factories: { base: string; region: string }[]): string[] {
  const used = new Set<string>();
  return factories.map(({ base, region }) => {
    const isShared = factories.filter((f) => f.base === base).length > 1;
    const name = isShared ? `${base}, ${region.toLowerCase()}` : base;
    let unique = name;
    for (let i = 2; used.has(unique); i++) unique = `${name} ${i}`;
    used.add(unique);
    return unique.slice(0, MAX_NAME);
  });
}
const baseName = (running: Running) => {
  const products = productsOf(running);
  const isPlant = !!running.generators.length;
  if (isPlant && products.every(isRaw)) return 'Power plant';
  if (products.length) return automaticName(products.map((id: ItemId) => ({ id }))) + (isPlant ? ' and power' : '');
  const [first] = running.groups;
  return first ? first.recipe : 'Factory';
};

/** Gives every group the id of the factory it was in the last save, the one it shares the most buildings with. */
function idsFor(groups: string[][], before: Game | null): string[] {
  const owners = new Map((before?.factories ?? []).flatMap((f) => f.marks.map((mark) => [mark, f.id] as const)));
  const pairs = groups.flatMap((marks, group) => {
    const shared = new Map<string, number>();
    marks.forEach((mark) => {
      const id = owners.get(mark);
      if (id) shared.set(id, (shared.get(id) ?? 0) + 1);
    });
    return [...shared].map(([id, count]) => ({ group, id, count }));
  });
  const ids: string[] = [];
  const taken = new Set<string>();
  pairs
    .sort((a, b) => b.count - a.count)
    .forEach(({ group, id }) => {
      if (ids[group] || taken.has(id)) return;
      ids[group] = id;
      taken.add(id);
    });
  return groups.map((_, i) => ids[i] ?? newId());
}

/**
 * The factories in a save, with what they are linked by.
 *
 * @param before the last save. Factories that stand in both keep their id, so that plans can go on taking parts from them.
 */
export function readGame(saved: SavedGame, before: Game | null = null): Game {
  const { buildings, feeds, deliveries } = saved;
  const groups = groupBuildings(buildings, feeds);
  const ownerOf: number[] = [];
  groups.forEach((group, g) => group.forEach((i) => (ownerOf[i] = g)));
  const marks = groups.map((group) => group.map((i) => buildings[i].key));
  const ids = idsFor(marks, before);

  const described = groups.map((group) => {
    const members = group.map((i) => buildings[i]);
    const middle = (axis: 'x' | 'y') => Math.round(members.reduce((sum, b) => sum + b[axis], 0) / members.length);
    const at = keepOnMap({ x: middle('x'), y: middle('y') });
    const running = runningOf(members);
    return { at, running, base: baseName(running), region: regionName(at) };
  });
  const names = nameAll(described);
  const endsOf = (g: number) => {
    const ends: Delivery[] = [];
    deliveries.forEach(({ item, from, to }) => {
      if (ownerOf[from] === g && !ends.some((d) => d.item === item && d.to === to)) ends.push({ item, to });
    });
    return ends;
  };

  const links = new Map<string, Link>();
  feeds.forEach(({ item, from, to }) => {
    const [giver, taker] = [ownerOf[from], ownerOf[to]];
    if (giver !== taker) links.set(`${item}:${giver}:${taker}`, { item, from: ids[giver], to: ids[taker] });
  });
  return {
    name: saved.name.slice(0, MAX_NAME),
    savedAt: saved.savedAt,
    factories: described.map(({ at, running }, g): GameFactory => ({
      id: ids[g],
      name: names[g],
      at: { x: at.x, y: at.y },
      running,
      ends: endsOf(g),
      marks: marks[g],
    })),
    links: [...links.values()],
    ...readRailway(saved),
  };
}
