import { ITEMS } from '../data/recipes';
import { DEFAULT_RECIPE, hasKey, itemName, RECIPES_BY_ITEM } from '../core/catalog';
import { MAX_RATE, MAX_SUPPLY, toRate } from '../core/format';
import { isPlain, textOf } from '../core/plain';
import { MAX_CLOCK } from '../core/solver';
import type { Imports, Incoming, ItemId, MinerTier, Pace, Point, Rates, RecipeChoice, Source, Target } from '../types';
import type { Machines } from '../map/mining';
import { ITEMS_ON_MAP, nodeOutput } from '../map/siting';
import { cleanNodes, cleanSite } from '../map/terrain';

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
  /** Raw materials and imports at hand, a minute. */
  have: Rates;
  /** Where the factory stands. */
  site: Point | null;
  /** The place is only tried out. The plan is still a quick plan, and its nodes are free for others. */
  isTrial: boolean;
  /** During a trial, the nearest nodes are picked again after every change, until one is chosen by hand. */
  autoNodes: boolean;
  /** Nodes that feed the factory, by their place in `NODES`. */
  nodes: number[];
  miner: MinerTier;
  /** How fast miners and extractors run, one of `SPEEDS`. */
  minerSpeed: number;
  /** How a factory was when its changes were last kept. What differs from it is a draft. Null for a quick plan. */
  kept: Design | null;
}
/** A plan as the app works with it. */
export interface PlanContent extends PlanBase {
  rec: RecipeChoice;
}
/** A plan as it is stored: recipes by name, so it stays readable and small. */
export interface StoredPlan extends PlanBase {
  rec: Record<ItemId, string>;
}

/** What is a draft until it is kept. The rest says what stands already, or is only about how it looks. */
const DESIGN = [
  'goals',
  'rec',
  'bring',
  'partly',
  'pace',
  'preset',
  'speed',
  'have',
  'nodes',
  'miner',
  'minerSpeed',
] as const;
export type Design = Pick<StoredPlan, (typeof DESIGN)[number]>;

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

/** Everything a plan can make: parts, and raw materials that have nodes on the map. */
export const PRODUCTS: ItemId[] = [...Object.keys(DEFAULT_RECIPE), ...ITEMS_ON_MAP];
const PRODUCT_IDS = new Set(PRODUCTS);
export const isProduct = (id: ItemId) => PRODUCT_IDS.has(id);

/** What a new product starts with: about as much as one machine makes, unless an amount was given. */
export const firstGoal = (id: ItemId, amount = 0): Goal => {
  const oneMachine = DEFAULT_RECIPE[id]?.out ?? nodeOutput({ item: id, purity: 1, well: false }, DEFAULT_MINER);
  return { id, text: String(Math.min(amount, MAX_RATE) || Math.max(1, Math.round(oneMachine))) };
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
  isTrial: false,
  autoNodes: false,
  nodes: [],
  miner: DEFAULT_MINER,
  minerSpeed: 1,
  kept: null,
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
  isTrial,
  autoNodes,
  nodes,
  miner,
  minerSpeed,
  kept,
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
  isTrial,
  autoNodes,
  nodes,
  miner,
  minerSpeed,
  kept,
});

const pickDesign = <T extends Pick<PlanContent | StoredPlan, (typeof DESIGN)[number]>>(plan: T) =>
  Object.fromEntries(DESIGN.map((key) => [key, plan[key]])) as Pick<T, (typeof DESIGN)[number]>;

export function packPlan(plan: PlanContent): StoredPlan {
  const rec: Record<ItemId, string> = {};
  Object.entries(plan.rec).forEach(([id, recipe]) => {
    if (recipe) rec[id] = recipe.name;
  });
  const stored: StoredPlan = { ...contentOf(plan), rec, nodes: plan.site ? plan.nodes : [] };
  return { ...stored, kept: isPlaced(plan) ? (plan.kept ?? pickDesign(stored)) : null };
}
/** How the plan is right now, the way it is kept. */
export const designOf = (plan: PlanContent): Design => pickDesign(packPlan(plan));
/** Whether a factory has changes that aren't kept yet. */
export const isStoredDraft = (plan: StoredPlan) => !!plan.kept && textOf(pickDesign(plan)) !== textOf(plan.kept);
export const isDraft = (plan: PlanContent) => isStoredDraft(packPlan(plan));

/** Whether it is a factory on the map. Any other plan is a quick plan. */
export const isPlaced = ({ site, isTrial }: Pick<PlanBase, 'site' | 'isTrial'>) => !!site && !isTrial;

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

const isNumber = (v: unknown): v is number => Number.isFinite(v);
const isPoint = (v: unknown): v is Point =>
  isPlain(v) && [v.x, v.y].every((n) => isNumber(n) && Math.abs(n) <= 100_000);
const areMachines = (v: unknown): v is Machines =>
  isPlain(v) && typeof v.machine === 'string' && [v.count, v.shards].every((n) => isNumber(n) && n >= 0);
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

const isGoal = (g: unknown): g is Goal =>
  isPlain(g) && typeof g.id === 'string' && isProduct(g.id) && typeof g.text === 'string' && parseFloat(g.text) > 0;
const isSource = (s: unknown): s is Source =>
  isPlain(s) &&
  typeof s.from === 'string' &&
  s.from.length < 40 &&
  (s.rate === undefined || (isNumber(s.rate) && s.rate > 0 && s.rate <= MAX_RATE));
function cleanImports(bring: unknown, goals: Goal[]): Imports {
  const known = cleanRecord(bring, (v, id): v is unknown[] => Array.isArray(v) && !goals.some((g) => g.id === id));
  const cleanSources = (list: unknown[]) => {
    const sources = list.filter(isSource).slice(0, 50);
    const once = sources.filter((s, i) => sources.findIndex((o) => o.from === s.from) === i);
    return once.map(({ from, rate }) => (rate ? { from, rate } : { from }));
  };
  return Object.fromEntries(Object.entries(known).map(([id, list]) => [id, cleanSources(list)]));
}

/** All plans that parts come from, with the part each one gives. */
export const suppliersIn = ({ bring }: Pick<PlanBase, 'bring'>): (Source & { item: ItemId })[] =>
  Object.entries(bring).flatMap(([item, sources]) => sources.map((s) => ({ item, ...s })));
/** The ids of all plans that it takes parts from, also of those that only the draft or only the kept version does. */
export const sourcesOf = ({ bring, kept }: Pick<PlanBase, 'bring' | 'kept'>) =>
  new Set([{ bring }, ...(kept ? [kept] : [])].flatMap((p) => suppliersIn(p).map((s) => s.from)));
/**
 * The same plan with a part imported from these plans. None is for not decided, and null makes it here. One source that
 * is alone gives whatever is needed, also when that changes.
 */
export function withSources(
  plan: Pick<PlanBase, 'bring' | 'partly'>,
  item: ItemId,
  sources: Source[] | null,
): Pick<PlanBase, 'bring' | 'partly'> {
  const bring = { ...plan.bring };
  if (!sources) {
    delete bring[item];
    return { bring, ...withPortion(plan, item, null) };
  }
  bring[item] = sources.length === 1 ? [{ from: sources[0].from }] : sources;
  return { bring, partly: plan.partly };
}

/** Whether there is anything in it worth opening. */
export const isUsablePlan = (plan: unknown): plan is UncheckedPlan =>
  isPlain(plan) && Array.isArray(plan.goals) && plan.goals.some(isGoal);

function cleanGoals(goals: unknown): Goal[] {
  const byId = new Map<ItemId, Goal>();
  (Array.isArray(goals) ? goals : []).filter(isGoal).forEach((g) => {
    if (!byId.has(g.id)) byId.set(g.id, { id: g.id, text: String(Math.min(parseFloat(g.text), MAX_RATE)) });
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
  const isTrial = !!site && plan.isTrial === true;
  const content: PlanContent = {
    goals,
    rec: cleanRecipes(plan.rec),
    bring,
    partly,
    speed: SPEEDS.find((s) => s === plan.speed) ?? 1,
    site,
    isTrial,
    autoNodes: isTrial && plan.autoNodes === true,
    nodes: site ? cleanNodes(plan.nodes) : [],
    miner: plan.miner === 1 || plan.miner === 3 ? plan.miner : DEFAULT_MINER,
    minerSpeed: SPEEDS.find((s) => s === plan.minerSpeed) ?? 1,
    have: cleanRecord(plan.have, (v): v is number => isNumber(v) && v >= 0 && v <= MAX_SUPPLY),
    pace: cleanRecord(plan.pace, (v): v is number => isNumber(v) && v > 0 && v <= MAX_CLOCK),
    built: cleanRecord(plan.built, isBuilt),
    pos: cleanRecord(plan.pos, isPoint),
    preset: PRESETS.includes(plan.preset) ? (plan.preset as Preset) : 'standard',
    kept: null,
  };
  if (isPlaced(content)) content.kept = isUsablePlan(plan.kept) ? designOf(unpackDesign(plan.kept)) : designOf(content);
  return content;
}
/** Reads what was kept of a factory. Its place and what is built are not in it. */
const unpackDesign = (design: UncheckedPlan) => unpackPlan({ ...design, site: { x: 0, y: 0 }, isTrial: true });
/** The factory as it was kept, without the draft. */
export const keptOf = (plan: PlanContent): PlanContent =>
  plan.kept ? { ...plan, ...pickDesign(unpackDesign(plan.kept)) } : plan;

/** A plan from outside the way the app itself would store it, so that only real changes make a difference. */
export const cleanPlan = (id: string, plan: UncheckedPlan): SavedPlan => ({
  id,
  name: cleanName(plan.name),
  ...packPlan(unpackPlan(plan)),
});
