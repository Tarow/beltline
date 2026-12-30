import type { ItemId, Point } from '../types';

/** What a save says about someone's game. It is only looked at, and a newer save takes its place. */
export interface Game {
  /** What the player calls their game. */
  name: string;
  /** When it was saved, in milliseconds. Null if the file didn't say. */
  savedAt: number | null;
  factories: GameFactory[];
  links: Link[];
  stations: Station[];
  lines: TrainLine[];
  /** Railway tracks, each as x and y in turns. */
  tracks: number[][];
}

/** Machines that stand together. */
export interface GameFactory {
  id: string;
  name: string;
  at: Point;
  running: Running;
  /** Where its output is used up or kept, for what goes to no other factory. */
  ends: Delivery[];
  /** Where each of its buildings stands. The same factory in a newer save is found by these. */
  marks: string[];
}
/** One part that is carried from one factory to another. */
export interface Link {
  item: ItemId;
  from: string;
  to: string;
}
export interface Station {
  name: string;
  at: Point;
}
export interface TrainLine {
  name: string;
  path: Point[];
}

/** The AWESOME Sink, the Space Elevator, the Dimensional Depot or a container. */
export type End = 'sink' | 'elevator' | 'depot' | 'storage';
export interface Delivery {
  item: ItemId;
  to: End;
}

/** What stands in a factory. */
export interface Running {
  groups: MachineGroup[];
  mining: MinerGroup[];
  generators: GeneratorGroup[];
}

interface Group {
  count: number;
  /** 1 is 100%. */
  clock: number;
  /** The part of the time they were busy, from 0 to 1, for all of them together. Left out if nobody measured it. */
  uptime?: number;
}
/** Machines that do the same at the same speed. */
export interface MachineGroup extends Group {
  /** By name, as in plans. */
  recipe: string;
  /** How many times the output somersloops make of it. */
  boost?: number;
}
export interface GeneratorGroup extends Group {
  machine: string;
  /** A geothermal generator burns nothing. */
  fuel?: ItemId;
}
export interface MinerGroup extends Group {
  item: ItemId;
  machine: string;
  /** The node under it, by its place in `NODES`. Such a miner is always alone in its group. */
  node?: number;
}
