import type { ItemId, Point } from '../types';
import type { End } from '../game/types';

/** One machine, miner or generator as it stands in a save. */
export interface SavedBuilding {
  /** Where it stands in whole metres, which tells it apart from every other one, also in a newer save. */
  key: string;
  kind: 'machine' | 'miner' | 'generator';
  machine: string;
  x: number;
  y: number;
  clock: number;
  /** The part of the time it was busy lately, from 0 to 1. Null if the game had not measured it yet. */
  uptime: number | null;
  /** By name, for a machine. */
  recipe?: string;
  /** What a miner digs up. */
  item?: ItemId;
  /** The node under a miner, by its place in `NODES`. */
  node?: number;
  /** What a generator burns. */
  fuel?: ItemId;
  /** How many times the output somersloops make of it. */
  boost?: number;
}

/** A belt or a pipe that carries something from one building to another. Both by their place in the list. */
export interface Feed {
  item: ItemId;
  from: number;
  to: number;
  /** The train line it takes on the way, by its place in the list of trains. */
  train?: number;
}
/** Where something goes to be used up or kept. */
export interface Delivery {
  item: ItemId;
  from: number;
  to: End;
}

export interface SavedStation {
  name: string;
  x: number;
  y: number;
}
export interface SavedTrain {
  name: string;
  /** Stations in the order of its timetable, by their place in the list. */
  stops: number[];
}

/** Everything the app takes from a save. */
export interface SavedGame {
  /** What the player calls their game. */
  name: string;
  /** When it was saved, in milliseconds. Null if the file doesn't say. */
  savedAt: number | null;
  buildings: SavedBuilding[];
  feeds: Feed[];
  deliveries: Delivery[];
  /** Alternate recipes. */
  unlocked: string[];
  /** The highest tier of each that can be built. 0 if the save doesn't say. */
  best: { belt: number; pipe: number; miner: number };
  stations: SavedStation[];
  trains: SavedTrain[];
  tracks: Point[][];
}
