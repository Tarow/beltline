export type ItemId = string;
export type Rates = Record<ItemId, number>;

export interface Recipe {
  name: string;
  machine: string;
  /** Has to be unlocked with a hard drive. */
  alt: boolean;
  item: ItemId;
  /** Rates are per minute, for one machine at 100%. */
  out: number;
  ins: Rates;
  by: Rates;
  /** MW for one machine at 100%. */
  power: number;
}

/** A product to make, and how many a minute. */
export interface Target {
  id: ItemId;
  rate: number;
}

/** Recipes chosen per item. Items without an entry use their default recipe. */
export type RecipeChoice = Partial<Record<ItemId, Recipe | null>>;
/** Parts that come from elsewhere: a plan's id, or `true` for somewhere outside the saved plans. */
export type Imports = Record<ItemId, string | boolean>;
/** What the solver knows of it. A number is all that comes in, and the rest is made here. */
export type Incoming = Record<ItemId, string | boolean | number>;
/** Where a part comes from, with how much a minute. Without an amount it is whatever is still needed. */
export interface Source {
  from: string;
  rate?: number;
}
/** Clock speeds for the steps that were set by hand. 1 is 100%. */
export type Pace = Record<ItemId, number>;
/** Names of the alternate recipes the player has unlocked. */
export type Unlocked = Record<string, number>;

/** What a step needs machines for. Only present on parts that are made in the plan. */
export interface Production {
  recipe: Recipe;
  /** Machines needed at exactly 100%, not rounded. */
  need: number;
  /** Fewest machines possible, with three power shards each. */
  min: number;
  /** Machines used unless set by hand. */
  base: number;
  count: number;
  clock: number;
  shards: number;
  power: number;
}

export interface PlanNode {
  id: ItemId;
  /** Made, mined or brought in a minute, by-products from other steps not included. */
  rate: number;
  /** What comes from outside. All of `rate` if it isn't made here, or an amount that comes on top of it. */
  brought: number;
  /** Used by other steps and by the goals. */
  want: number;
  spare: number;
  made: Production | null;
  ins: Rates;
  by: Rates;
  /** Steps that give this part as a by-product. */
  from: { id: ItemId; q: number }[];
  goal: boolean;
}

export interface Solution {
  nodes: Record<ItemId, PlanNode>;
  /** Every item in the plan, ingredients before what they are used for. */
  order: ItemId[];
  machines: number;
  power: number;
  /** Raw materials a minute, water not included. */
  ore: number;
  /** The recipes feed each other in a way that never settles, so there is no answer. */
  loops: boolean;
}

export type Objective = 'machines' | 'ore';

export interface Point {
  x: number;
  y: number;
}

export type MinerTier = 1 | 2 | 3;

/** How a large surface is shown: scaled by `k`, then moved by `x` and `y`. */
export interface Viewport extends Point {
  k: number;
}
