import { ITEMS } from '../data/recipes';
import { DEFAULT_RECIPE, hasKey, isRaw, itemName, RECIPES_BY_ITEM } from '../core/catalog';
import { ceilHundredths, MAX_RATE, MAX_SUPPLY, toRate } from '../core/format';
import { isPlain } from '../core/plain';
import { MAX_CLOCK } from '../core/solver';
import type { Imports, Incoming, ItemId, MinerTier, Pace, Point, Rates, RecipeChoice, Source, Target } from '../types';
import type { Machines } from '../map/mining';
import { cleanNodes, cleanSite, type Site } from '../map/terrain';

/** A product to make. The amount is kept as text, so that what a person typed is shown back unchanged. */
export interface Goal {
  id: ItemId;
  text: string;
}
/** What of a step stands already. */
export interface BuiltStep {
  /** What the machines were set to. Miners have none. */
  recipe?: string;
  machines: Machines[];
}
export type Preset = 'standard' | 'machines' | 'ore' | 'custom';

const PRESETS: unknown[] = ['standard', 'machines', 'ore', 'custom'];
export const DEFAULT_MINER: MinerTier = 2;
export const SPEEDS = [1, 1.5, 2, 2.5];
export const MAX_NAME = 60;

interface PlanBase {
  goals: Goal[];
  bring: Imports;
  /** How much of a part comes in, for those that are in `bring` and also made here. */
  partly: Rates;
  pace: Pace;
  preset: Preset;
  /** Where cards were dragged to. The rest are placed automatically. */
  pos: Record<ItemId, Point>;
  built: Record<ItemId, BuiltStep>;
  /** Top speed for all machines. 1 is 100%. */
  speed: number;
  /** Raw materials at hand, a minute. */
  have: Rates;
  site: Site | null;
  /** Nodes that feed the factory, by their place in `NODES`. */
  nodes: number[];
  miner: MinerTier;
  /** How fast miners and extractors run, one of `SPEEDS`. */
  minerSpeed: number;
}
/** A plan as the app works with it. */
export interface PlanContent extends PlanBase {
  rec: RecipeChoice;
}
/** A plan as it is stored: recipes by name, so it stays readable and small. */
export interface StoredPlan extends PlanBase {
  rec: Record<ItemId, string>;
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

/** What a new product starts with: about as much as one machine makes, unless an amount was given. */
export const firstGoal = (id: ItemId, amount = 0): Goal => ({
  id,
  text: String(Math.min(amount, MAX_RATE) || Math.max(1, Math.round(DEFAULT_RECIPE[id].out))),
});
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

/** Only what belongs to the plan, from something that has more. */
export const contentOf = ({
  goals,
  rec,
  bring,
  partly,
  pace,
  preset,
  pos,
  built,
  speed,
  have,
  site,
  nodes,
  miner,
  minerSpeed,
}: PlanContent): PlanContent => ({
  goals,
  rec,
  bring,
  partly,
  pace,
  preset,
  pos,
  built,
  speed,
  have,
  site,
  nodes,
  miner,
  minerSpeed,
});

export function packPlan(plan: PlanContent): StoredPlan {
  const rec: Record<ItemId, string> = {};
  Object.entries(plan.rec).forEach(([id, recipe]) => {
    if (recipe) rec[id] = recipe.name;
  });
  return { ...contentOf(plan), rec, nodes: plan.site ? plan.nodes : [] };
}

/** What comes from outside, as the solver needs to know it. */
export const incomingOf = ({ bring, partly }: Pick<PlanBase, 'bring' | 'partly'>): Incoming =>
  Object.fromEntries(Object.keys(bring).map((id) => [id, partly[id] ?? true]));
/** The same plan with only this much of a part from outside, or all of it. */
export const withPortion = ({ partly }: Pick<PlanBase, 'partly'>, item: ItemId, amount: number | null) => {
  const next = { ...partly };
  if (amount) next[item] = amount;
  else delete next[item];
  return { partly: next };
};

/** Nodes on which its miners stand already. */
export const minedNodes = ({ built }: Pick<PlanBase, 'built'>) =>
  Object.values(built).flatMap((step) => step.machines.flatMap((m) => m.nodes ?? []));

const isNumber = (v: unknown): v is number => Number.isFinite(v);
const isPoint = (v: unknown): v is Point =>
  isPlain(v) && [v.x, v.y].every((n) => isNumber(n) && Math.abs(n) <= 100_000);
const areMachines = (v: unknown): v is Machines =>
  isPlain(v) &&
  typeof v.machine === 'string' &&
  [v.count, v.shards].every((n) => isNumber(n) && n >= 0) &&
  (v.nodes === undefined || (Array.isArray(v.nodes) && cleanNodes(v.nodes).length === v.nodes.length));
const isBuilt = (v: unknown): v is BuiltStep =>
  isPlain(v) &&
  (v.recipe === undefined || typeof v.recipe === 'string') &&
  Array.isArray(v.machines) &&
  v.machines.every(areMachines);

/** Keeps the entries that belong to a real item and have a sensible value. */
const cleanRecord = <T>(record: unknown, isValid: (value: unknown, id: ItemId) => value is T): Record<ItemId, T> =>
  Object.fromEntries(
    Object.entries(isPlain(record) ? record : {}).filter(
      (e): e is [ItemId, T] => hasKey(ITEMS, e[0]) && isValid(e[1], e[0]),
    ),
  );

const isGoal = (g: unknown): g is { id: ItemId; text: string | number } =>
  isPlain(g) &&
  typeof g.id === 'string' &&
  hasKey(DEFAULT_RECIPE, g.id) &&
  (typeof g.text === 'string' || typeof g.text === 'number') &&
  parseFloat(String(g.text)) > 0;
const isSource = (s: unknown): s is Source =>
  isPlain(s) &&
  typeof s.from === 'string' &&
  s.from.length < 40 &&
  (s.rate === undefined || (isNumber(s.rate) && s.rate > 0 && s.rate <= MAX_RATE));
function cleanImports(bring: unknown, goals: Goal[]): Imports {
  const known = cleanRecord(
    bring,
    (v, id): v is unknown[] | true => (v === true || Array.isArray(v)) && !goals.some((g) => g.id === id),
  );
  const cleanSources = (list: unknown[]) => {
    const sources = list.filter(isSource).slice(0, 50);
    const once = sources.filter((s, i) => sources.findIndex((o) => o.from === s.from) === i);
    return once.length ? once.map(({ from, rate }) => (rate ? { from, rate } : { from })) : true;
  };
  return Object.fromEntries(Object.entries(known).map(([id, v]) => [id, v === true ? v : cleanSources(v)]));
}

/** The plans that a part comes from. */
export const sourcesIn = ({ bring }: Pick<PlanBase, 'bring'>, item: ItemId): Source[] => {
  const sources = bring[item];
  return Array.isArray(sources) ? sources : [];
};
/** All of them, with the part each one gives. */
export const suppliersIn = (plan: Pick<PlanBase, 'bring'>): (Source & { item: ItemId })[] =>
  Object.keys(plan.bring).flatMap((item) => sourcesIn(plan, item).map((s) => ({ item, ...s })));
/**
 * The same plan with a part from somewhere else. `true` is outside of all plans, and `false` makes it here. One source
 * that is alone gives whatever is needed, also when that changes.
 */
export function withSources(
  plan: Pick<PlanBase, 'bring' | 'partly'>,
  item: ItemId,
  sources: Source[] | boolean,
): Pick<PlanBase, 'bring' | 'partly'> {
  const bring = { ...plan.bring };
  if (sources === false) {
    delete bring[item];
    return { bring, ...withPortion(plan, item, null) };
  }
  if (sources === true || !sources.length) bring[item] = true;
  else bring[item] = sources.length === 1 ? [{ from: sources[0].from }] : sources;
  return { bring, partly: plan.partly };
}

/** Whether there is anything in it worth opening. */
export const isUsablePlan = (plan: unknown): plan is UncheckedPlan =>
  isPlain(plan) && Array.isArray(plan.goals) && plan.goals.some(isGoal);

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
  const bring = cleanImports(plan.bring, goals);
  const partly = cleanRecord(plan.partly, (v, id): v is number => !!bring[id] && isNumber(v) && v > 0 && v <= MAX_RATE);
  const site = cleanSite(plan.site);
  return {
    goals,
    rec: cleanRecipes(plan.rec),
    bring,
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

/** A plan from outside the way the app itself would store it, so that only real changes make a difference. */
export const cleanPlan = (id: string, plan: UncheckedPlan): SavedPlan => ({
  id,
  name: cleanName(plan.name),
  ...packPlan(unpackPlan(plan)),
});
