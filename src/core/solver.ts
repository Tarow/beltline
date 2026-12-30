import { DEFAULT_RECIPE, isRaw } from './catalog';
import type {
  Incoming,
  ItemId,
  Pace,
  PlanNode,
  Production,
  Rates,
  Recipe,
  RecipeChoice,
  Solution,
  Target,
} from '../types';

/** The most three power shards allow. */
export const MAX_CLOCK = 2.5;
/** Rates below this are rounding noise. */
export const TINY = 1e-6;
export const POWER_EXPONENT = 1.321929;
const MAX_ROUNDS = 400;

/** Power shards one machine needs to run this fast. */
export const shardsFor = (clock: number) => [1, 1.5, 2].filter((limit) => clock > limit + 1e-9).length;

function production(recipe: Recipe, need: number, pace: number | undefined, maxClock: number): Production {
  const min = Math.max(1, Math.ceil(need / MAX_CLOCK - 1e-9));
  const base = Math.max(min, Math.ceil(need / maxClock - 1e-9));
  const count = pace ? Math.max(min, Math.ceil(need / pace - 1e-6)) : base;
  const clock = need / count;
  const power = count * recipe.power * Math.pow(clock, POWER_EXPONENT);
  return { recipe, need, min, base, count, clock, shards: shardsFor(clock), power };
}

/** Whether all of a part comes from outside. */
export const isBroughtIn = (imports: Incoming, id: ItemId) => !!imports[id] && typeof imports[id] !== 'number';

/** Which recipe makes each item the goals lead to, and the items in the order they are made. */
function trace(goal: Rates, recipes: RecipeChoice, imports: Incoming) {
  const picked: Record<ItemId, Recipe | null> = {};
  const order: ItemId[] = [];
  const visit = (id: ItemId) => {
    if (id in picked) return;
    const recipe = isBroughtIn(imports, id) && !goal[id] ? null : recipes[id] || DEFAULT_RECIPE[id] || null;
    picked[id] = recipe;
    if (recipe) Object.keys(recipe.ins).forEach(visit);
    order.push(id);
  };
  Object.keys(goal).forEach(visit);
  return { picked, order };
}

/**
 * Works out every rate, using up by-products before making more. Recipes that feed each other are repeated until the
 * rates settle; if they never do, `loops` is set.
 *
 * @param maxClock how fast machines may run: 1 is 100%, 2.5 is the most
 * @param pace steps set by hand, each with its own top speed
 */
export function solve(
  goals: Target[],
  recipes: RecipeChoice = {},
  imports: Incoming = {},
  pace: Pace = {},
  maxClock = 1,
): Solution {
  const goal: Rates = {};
  goals.forEach((g) => (goal[g.id] = (goal[g.id] || 0) + g.rate));
  const { picked, order } = trace(goal, recipes, imports);

  // For each item, what uses it and what gives it as an extra, per unit of that other item made.
  const users: Record<ItemId, [ItemId, number][]> = {};
  const makers: Record<ItemId, [ItemId, number][]> = {};
  const rate: Rates = {};
  order.forEach((id) => {
    users[id] = [];
    makers[id] = [];
    rate[id] = 0;
  });
  order.forEach((id) => {
    const recipe = picked[id];
    if (!recipe) return;
    Object.entries(recipe.ins).forEach(([k, q]) => users[k].push([id, q / recipe.out]));
    Object.entries(recipe.by).forEach(([k, q]) => makers[k]?.push([id, q / recipe.out]));
  });
  const wanted = (id: ItemId) => users[id].reduce((sum, [k, q]) => sum + rate[k] * q, goal[id] || 0);
  const givenFree = (id: ItemId) => makers[id].reduce((sum, [k, q]) => sum + rate[k] * q, 0);

  /** A set amount from outside. It is used up before anything is made. */
  const incoming = (id: ItemId) => (typeof imports[id] === 'number' && !goal[id] ? imports[id] : 0);

  const productsFirst = order.slice().reverse();
  let loops = true;
  let lastChange = Infinity;
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    let change = 0;
    let largest = 1;
    productsFirst.forEach((id) => {
      const next = Math.max(0, wanted(id) - givenFree(id) - incoming(id));
      change = Math.max(change, Math.abs(next - rate[id]));
      largest = Math.max(largest, next);
      rate[id] = next;
    });
    if (change < 1e-9 * largest) {
      loops = false;
      break;
    }
    // Give up early when the rates aren't getting closer to an answer.
    if (round % 25 === 0) {
      if (change > lastChange * 0.8) break;
      lastChange = change;
    }
  }

  const nodes: Record<ItemId, PlanNode> = {};
  const nodeFor = (id: ItemId) =>
    (nodes[id] ??= {
      id,
      rate: 0,
      brought: 0,
      want: 0,
      spare: 0,
      made: null,
      ins: {},
      by: {},
      from: [],
      goal: !!goal[id],
    });
  let machines = 0;
  let power = 0;
  let ore = 0;
  order.forEach((id) => {
    const want = wanted(id);
    const free = givenFree(id);
    if (want < TINY && free < TINY && !goal[id]) return;
    const node = nodeFor(id);
    const recipe = picked[id];
    node.rate = rate[id];
    node.want = want;
    node.spare = Math.max(0, free - want);
    if (node.spare < TINY) node.spare = 0;
    const isOutside = isBroughtIn(imports, id) && !goal[id];
    node.brought = isOutside ? rate[id] : Math.min(incoming(id), Math.max(0, want - free));
    if (!recipe) {
      if (isRaw(id) && id !== 'water' && !isOutside) ore += rate[id];
      return;
    }
    if (rate[id] < TINY) return;
    const made = production(recipe, rate[id] / recipe.out, pace[id], maxClock);
    node.made = made;
    machines += made.count;
    power += made.power;
    Object.entries(recipe.ins).forEach(([k, q]) => (node.ins[k] = q * made.need));
  });
  Object.values(nodes).forEach((node) => {
    const made = node.made;
    if (!made) return;
    Object.entries(made.recipe.by).forEach(([k, perMachine]) => {
      const q = perMachine * made.need;
      node.by[k] = q;
      const target = nodeFor(k);
      target.from.push({ id: node.id, q });
      if (!(k in picked)) target.spare += q;
    });
  });
  const leftovers = Object.keys(nodes).filter((id) => !(id in picked));
  return { nodes, order: order.filter((id) => nodes[id]).concat(leftovers), machines, power, ore, loops };
}
