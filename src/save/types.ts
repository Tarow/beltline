import type { ItemId } from '../types';

/** One machine or miner as it stands in a save. */
export interface SavedBuilding {
  kind: 'machine' | 'miner';
  machine: string;
  x: number;
  y: number;
  clock: number;
  /** By name, for a machine. A generator has the one for its fuel. */
  recipe?: string;
  /** What a miner digs up. */
  item?: ItemId;
  /** The node under a miner, by its place in `NODES`. */
  node?: number;
  /** How many times the output somersloops make of it. */
  boost?: number;
  /** A miner without a belt or pipe, so nothing leaves it. */
  isUnconnected?: true;
}

/** A belt, a pipe or a train that carries something from one building to another. Both by their place in the list. */
export interface Feed {
  item: ItemId;
  from: number;
  to: number;
  isByTrain?: true;
}

/** Everything the app takes from a save. */
export interface SavedGame {
  buildings: SavedBuilding[];
  feeds: Feed[];
  /** Alternate recipes. */
  unlocked: string[];
  /** The highest tier of each that can be built. 0 if the save doesn't say. */
  best: { belt: number; pipe: number; miner: number };
}
