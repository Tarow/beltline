import { ITEMS } from '../data/recipes';
import { DEFAULT_RECIPE, hasKey, isRaw, itemName, RECIPES_BY_ITEM } from '../core/catalog';
import { ceilHundredths, MAX_RATE, toRate } from '../core/format';
import { MAX_CLOCK } from '../core/solver';
import type { Imports, Incoming, ItemId, MinerTier, Pace, Point, Rates, RecipeChoice, Source, Target } from '../types';
import { cleanNodes, cleanSite, type Site } from '../map/terrain';

/** A product to make. The amount is kept as text, so that what a person typed is shown back unchanged. */
export interface Goal {
  id: ItemId;
  text: string;
}
/**
 * Machines of a step that stand already: how many, which machine, and the shards in them. Old plans only store how many.
 * Mining can take several kinds of machines. Then `m` lists them and `c` has the number of each.
 */
export type BuiltStep = number | { n: number; m: string; s: number; c?: number[] };
export type Preset = 'standard' | 'machines' | 'ore' | 'custom';

const PRESETS: unknown[] = ['standard', 'machines', 'ore', 'custom'];
export const DEFAULT_MINER: MinerTier = 2;
export const SPEEDS = [1, 1.5, 2, 2.5];
export const MAX_NAME = 60;
const MAX_SUPPLY = 1e6;

interface PlanBase {
  goals: Goal[];
  bring: Imports;
  /**
   * For parts that come from more than one other plan, or in a set amount. `bring` has the first of them, for versions
   * that only know one.
   */
  split?: Record<ItemId, Source[]>;
  /** How much of a part comes in, for those that are in `bring` and also made here. */
  partly?: Rates;
  pace: Pace;
  preset: Preset;
  /** Where cards were dragged to. The rest are placed automatically. */
  pos: Record<ItemId, Point>;
  built: Record<ItemId, BuiltStep>;
  /** Top speed for all machines. 1 is 100%. */
  speed: number;
  /** Raw materials at hand, a minute. */
  have: Rates;
}
/** A plan as the app works with it. */
export interface PlanContent extends PlanBase {
  split: Record<ItemId, Source[]>;
  partly: Rates;
  rec: RecipeChoice;
  site: Site | null;
  /** Nodes that feed the factory, by their place in `NODES`. */
  nodes: number[];
  miner: MinerTier;
  /** How fast miners and extractors run, one of `SPEEDS`. */
  minerSpeed: number;
}
/**
 * A plan as it is stored: recipes by name, so it stays readable and small. These names are in people's browsers, files
 * and links, so they can't be changed.
 */
export interface StoredPlan extends PlanBase {
  rec: Record<ItemId, string>;
  site?: Site;
  nodes?: number[];
  miner?: MinerTier;
  minerSpeed?: number;
}
export interface SavedPlan extends StoredPlan {
  id: string;
  name: string;
}
/** Something that says it is a plan. It can come from a stranger, so every value has to be checked. */
export type UncheckedPlan = { [K in keyof SavedPlan]?: unknown };

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** Until a plan is given a name, it is called after what it makes. */
export const automaticName = (goals: { id: ItemId }[]) => {
  const names = goals.map((g) => itemName(g.id));
  return names.length > 2 ? `${names[0]} and ${names.length - 1} more` : names.join(' and ');
};
export const cleanName = (name: unknown) => (typeof name === 'string' ? name.slice(0, MAX_NAME) : '');
export const toTargets = (goals: Goal[]): Target[] => goals.map((g) => ({ id: g.id, rate: toRate(g.text) }));

/** What a new product starts with: about as much as one machine makes. */
export const firstGoal = (id: ItemId): Goal => ({ id, text: String(Math.max(1, Math.round(DEFAULT_RECIPE[id].out))) });
/** The same goals with this much more of one item. */
export const withMore = (goals: Goal[], id: ItemId, amount: number): Goal[] => {
  if (!goals.some((g) => g.id === id)) return [...goals, { id, text: String(ceilHundredths(amount)) }];
  const more = (text: string) => String(Math.min(MAX_RATE, ceilHundredths(toRate(text) + amount)));
  return goals.map((g) => (g.id === id ? { ...g, text: more(g.text) } : g));
};

/** Everything in a plan that has only just been started. */
export const emptyPlan = (goals: Goal[]): PlanContent => ({
  goals,
  rec: {},
  bring: {},
  split: {},
  partly: {},
  pace: {},
  preset: 'standard',
  pos: {},
  built: {},
  speed: 1,
  have: {},
  site: null,
  nodes: [],
  miner: DEFAULT_MINER,
  minerSpeed: 1,
});

export function packPlan(plan: PlanContent): StoredPlan {
  const rec: Record<ItemId, string> = {};
  Object.entries(plan.rec).forEach(([id, recipe]) => {
    if (recipe) rec[id] = recipe.name;
  });
  return {
    goals: plan.goals,
    rec,
    bring: plan.bring,
    ...(Object.keys(plan.split).length ? { split: plan.split } : {}),
    ...(Object.keys(plan.partly).length ? { partly: plan.partly } : {}),
    pace: plan.pace,
    preset: plan.preset,
    pos: plan.pos,
    built: plan.built,
    speed: plan.speed,
    have: plan.have,
    ...(plan.site ? { site: plan.site, nodes: plan.nodes } : {}),
    ...(plan.miner !== DEFAULT_MINER ? { miner: plan.miner } : {}),
    ...(plan.minerSpeed !== 1 ? { minerSpeed: plan.minerSpeed } : {}),
  };
}

/** What comes from outside, as the solver needs to know it. */
export const incomingOf = ({ bring, partly }: Partial<Pick<PlanBase, 'bring' | 'partly'>>): Incoming => {
  const amounts = Object.entries(partly ?? {}).filter(([id]) => bring?.[id]);
  return amounts.length ? { ...bring, ...Object.fromEntries(amounts) } : (bring ?? {});
};
/** The same plan with only this much of a part from outside, or all of it. */
export const withPortion = ({ partly }: Pick<PlanBase, 'partly'>, item: ItemId, amount: number | null) => {
  const next = { ...partly };
  if (amount) next[item] = amount;
  else delete next[item];
  return { partly: next };
};

const isNumber = (v: unknown): v is number => Number.isFinite(v);
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const isPoint = (v: unknown): v is Point =>
  isRecord(v) && [v.x, v.y].every((n) => isNumber(n) && Math.abs(n) <= 100_000);
const isBuilt = (v: unknown): v is BuiltStep =>
  isRecord(v)
    ? isNumber(v.n) &&
      v.n > 0 &&
      isNumber(v.s) &&
      v.s >= 0 &&
      typeof v.m === 'string' &&
      (v.c === undefined || (Array.isArray(v.c) && v.c.every((n) => isNumber(n) && n >= 0)))
    : isNumber(v) && v > 0;

/** Keeps the entries that belong to a real item and have a sensible value. */
const cleanRecord = <T>(record: unknown, isValid: (value: unknown, id: ItemId) => value is T): Record<ItemId, T> =>
  Object.fromEntries(
    Object.entries(isRecord(record) ? record : {}).filter(
      (e): e is [ItemId, T] => hasKey(ITEMS, e[0]) && isValid(e[1], e[0]),
    ),
  );

const isGoal = (g: unknown): g is { id: ItemId; text: string | number } =>
  isRecord(g) &&
  typeof g.id === 'string' &&
  hasKey(DEFAULT_RECIPE, g.id) &&
  (typeof g.text === 'string' || typeof g.text === 'number') &&
  parseFloat(String(g.text)) > 0;
const isSource = (s: unknown): s is Source =>
  isRecord(s) &&
  typeof s.from === 'string' &&
  s.from.length < 40 &&
  (s.rate === undefined || (isNumber(s.rate) && s.rate > 0 && s.rate <= MAX_RATE));
/** Only for parts that are brought in from other plans, and only what `bring` alone can't say. */
function cleanSplit(split: unknown, bring: Imports): Record<ItemId, Source[]> {
  const lists = cleanRecord(split, (v, id): v is unknown[] => Array.isArray(v) && typeof bring[id] === 'string');
  const clean = Object.entries(lists).map(([id, list]): [ItemId, Source[]] => {
    const sources = list.filter(isSource).slice(0, 50);
    const once = sources.filter((s, i) => sources.findIndex((o) => o.from === s.from) === i);
    return [id, once.map(({ from, rate }) => (rate ? { from, rate } : { from }))];
  });
  return Object.fromEntries(clean.filter(([id, list]) => needsSplit(list) && list[0].from === bring[id]));
}
const needsSplit = (sources: Source[]) => sources.length > 1 || sources.some((s) => s.rate);

/** The plans that a part comes from. */
export const sourcesIn = ({ bring, split }: Pick<PlanBase, 'bring' | 'split'>, item: ItemId): Source[] => {
  const from = bring[item];
  return typeof from === 'string' ? (split?.[item] ?? [{ from }]) : [];
};
/** All of them, with the part each one gives. */
export const suppliersIn = (plan: Partial<Pick<PlanBase, 'bring' | 'split'>>): (Source & { item: ItemId })[] => {
  const { bring = {}, split } = plan;
  return Object.keys(bring).flatMap((item) => sourcesIn({ bring, split }, item).map((s) => ({ item, ...s })));
};
/** The same plan with a part from somewhere else. `true` is outside of all plans, and `false` makes it here. */
export function withSources<T extends Pick<PlanBase, 'bring' | 'split' | 'partly'>>(
  plan: T,
  item: ItemId,
  sources: Source[] | boolean,
): Pick<PlanContent, 'bring' | 'split' | 'partly'> {
  const bring = { ...plan.bring };
  const split = { ...plan.split };
  const { partly } = sources === false ? withPortion(plan, item, null) : { partly: { ...plan.partly } };
  delete split[item];
  if (sources === false) delete bring[item];
  else if (sources === true || !sources.length) bring[item] = true;
  else {
    bring[item] = sources[0].from;
    if (needsSplit(sources)) split[item] = sources;
  }
  return { bring, split, partly };
}

/** Leaves out what a stored plan only has if there is something in it. */
export function dropEmpty(plan: StoredPlan) {
  if (!Object.keys(plan.split ?? {}).length) delete plan.split;
  if (!Object.keys(plan.partly ?? {}).length) delete plan.partly;
}

/** Whether there is anything in it worth opening. */
export const isUsablePlan = (plan: unknown): plan is UncheckedPlan =>
  isRecord(plan) && Array.isArray(plan.goals) && plan.goals.some(isGoal);

function cleanGoals(goals: unknown): Goal[] {
  const byId = new Map<ItemId, Goal>();
  (Array.isArray(goals) ? goals : []).filter(isGoal).forEach((g) => {
    if (!byId.has(g.id)) byId.set(g.id, { id: g.id, text: String(Math.min(parseFloat(String(g.text)), MAX_RATE)) });
  });
  return byId.size ? [...byId.values()] : [{ id: 'reinforcedironplate', text: '5' }];
}

function cleanRecipes(rec: unknown): RecipeChoice {
  const find = (id: ItemId, name: unknown) =>
    (hasKey(RECIPES_BY_ITEM, id) ? RECIPES_BY_ITEM[id] : []).find((r) => r.name === name);
  const names = cleanRecord(rec, (name, id): name is string => !!find(id, name));
  return Object.fromEntries(Object.entries(names).map(([id, name]) => [id, find(id, name)]));
}

/** Reads a stored plan. Anything in it that no longer exists or makes no sense is skipped instead of breaking the page. */
export function unpackPlan(plan: UncheckedPlan): PlanContent {
  const goals = cleanGoals(plan.goals);
  const bring = cleanRecord(
    plan.bring,
    (v, id): v is string | true =>
      !goals.some((g) => g.id === id) && (v === true || (typeof v === 'string' && v.length < 40)),
  );
  const partly = cleanRecord(plan.partly, (v, id): v is number => !!bring[id] && isNumber(v) && v > 0 && v <= MAX_RATE);
  const site = cleanSite(plan.site);
  return {
    goals,
    rec: cleanRecipes(plan.rec),
    bring,
    split: cleanSplit(plan.split, bring),
    partly,
    speed: SPEEDS.find((s) => s === plan.speed) ?? 1,
    site,
    nodes: site ? cleanNodes(plan.nodes) : [],
    miner: plan.miner === 1 || plan.miner === 3 ? plan.miner : DEFAULT_MINER,
    minerSpeed: SPEEDS.find((s) => s === plan.minerSpeed) ?? 1,
    have: cleanRecord(plan.have, (v, id): v is number => isRaw(id) && isNumber(v) && v >= 0 && v <= MAX_SUPPLY),
    pace: cleanRecord(plan.pace, (v): v is number => isNumber(v) && v > 0 && v <= MAX_CLOCK),
    built: cleanRecord(plan.built, isBuilt),
    pos: cleanRecord(plan.pos, isPoint),
    preset: PRESETS.includes(plan.preset) ? (plan.preset as Preset) : 'standard',
  };
}
