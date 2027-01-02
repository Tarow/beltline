import { distance, regionName } from '../map/terrain';
import { automaticName, newId } from '../plan/content';
import type { ItemId, Point } from '../types';
import { groupBuildings, splitGroup } from './group';
import { productsOf } from './rates';
import type { SavedBuilding, SavedGame } from './types';

/** What a save has that could become a factory here. */
export interface FoundFactory {
  id: string;
  name: string;
  /** The most advanced one first. */
  products: ItemId[];
  /** Groups of buildings, by their place in the save. Several have been merged. */
  parts: number[][];
  /** The factory here that it looks like, or an empty text. */
  twin: string;
}
/** A factory that is here already. */
interface Known {
  name: string;
  at: Point | null;
  nodes: number[];
}

/** Closer than this to a factory, it is most likely the same one. */
const SAME_PLACE = 60;

export const nodesOf = (buildings: SavedBuilding[]) => [...new Set(buildings.flatMap((b) => b.node ?? []))];
/** The middle of the machines. Miners only count where nothing else stands. */
export const middleOf = (buildings: SavedBuilding[]): Point => {
  const machines = buildings.filter((b) => b.kind !== 'miner');
  const all = machines.length ? machines : buildings;
  const average = (axis: 'x' | 'y') => Math.round(all.reduce((sum, b) => sum + b[axis], 0) / all.length);
  return { x: average('x'), y: average('y') };
};
const isLike = (buildings: SavedBuilding[], { at, nodes }: Known) => {
  const own = nodesOf(buildings);
  const shared = own.filter((n) => nodes.includes(n)).length;
  return shared > own.length / 2 || (!!at && distance(at, middleOf(buildings)) < SAME_PLACE);
};

const buildingsOf = ({ buildings }: SavedGame, parts: number[][]) => parts.flat().map((i) => buildings[i]);
const plainName = ({ products }: Pick<FoundFactory, 'products'>) => automaticName(products.map((id) => ({ id })));

/** Named after what it makes, with the region and a number where another one has that name already. */
const nameFor = (game: SavedGame, factory: Omit<FoundFactory, 'name'>, taken: Set<string>) => {
  const plain = plainName(factory);
  if (!taken.has(plain)) return plain;
  const name = `${plain}, ${regionName(middleOf(buildingsOf(game, factory.parts)))}`;
  let unique = name;
  for (let n = 2; taken.has(unique); n++) unique = `${name} ${n}`;
  return unique;
};

function describe(game: SavedGame, parts: number[][], known: Known[], taken: Set<string>): FoundFactory {
  const buildings = buildingsOf(game, parts);
  const factory = {
    id: newId(),
    products: productsOf(buildings),
    parts,
    twin: known.find((k) => k.at && isLike(buildings, k))?.name ?? '',
  };
  return { ...factory, name: nameFor(game, factory, taken) };
}

/** Everything in a save that makes something, the largest first. Miners alone only count if something can leave them. */
export function findFactories(game: SavedGame, known: Known[]): FoundFactory[] {
  const taken = new Set(known.map((k) => k.name));
  return groupBuildings(game.buildings, game.feeds)
    .filter((group) => !group.every((i) => game.buildings[i].isUnconnected))
    .map((group) => {
      const factory = describe(game, [group], known, taken);
      taken.add(factory.name);
      return factory;
    })
    .filter((f) => f.products.length);
}

/** Puts these together as one, in the place of the first. */
export function mergeFound(game: SavedGame, found: FoundFactory[], ids: string[], known: Known[]) {
  const chosen = found.filter((f) => ids.includes(f.id));
  const rest = found.filter((f) => !ids.includes(f.id));
  const parts = chosen.flatMap((f) => f.parts);
  const merged = describe(game, parts, known, new Set([...known, ...rest].map((f) => f.name)));
  return { merged, found: found.flatMap((f) => (f === chosen[0] ? [merged] : chosen.includes(f) ? [] : [f])) };
}

/** What a factory can be split into: what was merged, or else the two sides of its widest gap. Null if it can't. */
export function partsOf({ buildings, feeds }: SavedGame, { parts }: FoundFactory): number[][] | null {
  if (parts.length > 1) return parts;
  const halves = splitGroup(parts[0], buildings, feeds);
  const makesSomething = (part: number[]) => productsOf(part.map((i) => buildings[i])).length > 0;
  return halves?.every(makesSomething) ? halves : null;
}

/** Puts these parts in the place of a factory. */
export function splitFound(game: SavedGame, found: FoundFactory[], id: string, parts: number[][], known: Known[]) {
  const taken = new Set([...known, ...found.filter((f) => f.id !== id)].map((f) => f.name));
  return found.flatMap((f) =>
    f.id !== id
      ? [f]
      : parts.map((part) => {
          const factory = describe(game, [part], known, taken);
          taken.add(factory.name);
          return factory;
        }),
  );
}
