import { DEFAULT_RECIPE, isRaw, isUnpackaging, lockedIn, POWER, RECIPES_BY_ITEM } from './catalog';
import { MAX_RATE } from './format';
import { isBroughtIn, solve } from './solver';
import type { Incoming, ItemId, Objective, PlanNode, Rates, RecipeChoice, Target, Unlocked } from '../types';

const MAX_PASSES = 8;
/** How far over a limit still counts as used up. */
const ROUNDING = 0.005;

/**
 * Finds the unlocked recipes that need the fewest machines, or the least raw material. Swaps one recipe at a time and
 * keeps what helps, until a whole pass changes nothing.
 *
 * @param fixed recipes to keep
 */
export function findBestRecipes(
  goals: Target[],
  imports: Incoming,
  owned: Unlocked,
  objective: Objective,
  maxClock = 1,
  fixed: RecipeChoice = {},
) {
  const recipes: RecipeChoice = { ...fixed };
  let current = solve(goals, recipes, imports, {}, maxClock);
  // A few parts only have an alternate recipe. Never start using one that isn't unlocked.
  const unavoidable = lockedIn(current, owned);
  for (let improved = true, pass = 0; improved && pass < MAX_PASSES; pass++) {
    improved = false;
    current.order
      .slice()
      .reverse()
      .forEach((id) => {
        // Another fuel would make it another power plant.
        if (!RECIPES_BY_ITEM[id] || isRaw(id) || id === POWER || !current.nodes[id]?.made) return;
        RECIPES_BY_ITEM[id].forEach((recipe) => {
          if ((recipe.alt && !owned[recipe.name]) || isUnpackaging(recipe)) return;
          const before = recipes[id];
          if ((before || DEFAULT_RECIPE[id]) === recipe) return;
          recipes[id] = recipe;
          const next = solve(goals, recipes, imports, {}, maxClock);
          if (
            !next.loops &&
            next[objective] < current[objective] - 1e-6 &&
            lockedIn(next, owned).every((k) => unavoidable.includes(k))
          ) {
            current = next;
            improved = true;
          } else if (before) recipes[id] = before;
          else delete recipes[id];
        });
      });
  }
  return recipes;
}

export interface ScaleOptions {
  goals: Target[];
  /** Raw materials at hand, a minute. Anything not listed counts as plenty. */
  have: Rates;
  imports: Incoming;
  maxClock: number;
  /** The recipes that would be used for these amounts. */
  recipesFor: (goals: Target[]) => RecipeChoice;
  /** Whether those recipes change with the amounts. */
  adaptive: boolean;
}
export interface ScaleResult {
  /** The largest amounts that fit, or null if nothing does. */
  to: Target[] | null;
  /** What runs out, the first one first. Empty if nothing does. */
  by: ItemId[];
}

const FIRST_LOOK_MS = 2500;
const SEARCH_MS = 900;
/** For each time after the first, when only some of the products are left. */
const MORE_SEARCH_MS = 300;

type Nodes = Record<ItemId, PlanNode>;

/** How much of a raw material or an import is taken from what there is. */
const takenOf = (nodes: Nodes, imports: Incoming, id: ItemId) => {
  if (isBroughtIn(imports, id)) return nodes[id]?.brought ?? 0;
  return nodes[id]?.made ? 0 : (nodes[id]?.rate ?? 0);
};

/** Which of these materials a product takes when it is made alone. */
export function materialsOf(goal: Target, ids: ItemId[], recipes: RecipeChoice, imports: Incoming, maxClock: number) {
  // What only partly comes in could cover each product alone, but not all of them.
  const whole: Incoming = {};
  Object.keys(imports).forEach((id) => isBroughtIn(imports, id) && (whole[id] = true));
  const { nodes } = solve([goal], recipes, whole, {}, maxClock);
  return ids.filter((id) => takenOf(nodes, imports, id) > 1e-9);
}

/**
 * How far the raw materials and imports at hand stretch. All products that use a limited material grow together until
 * one of these runs out. Those that don't use it go on from there. The others stay as they are. Returns null when no
 * product uses a limited material.
 */
export function scaleToSupply(options: ScaleOptions): ScaleResult | null {
  const known = new Map<string, RecipeChoice>();
  const recipesFor = (goals: Target[]) => {
    const key = goals.map((g) => g.rate).join();
    const recipes = known.get(key) ?? options.recipesFor(goals);
    known.set(key, recipes);
    return recipes;
  };
  const held = new Set<ItemId>();
  const by: ItemId[] = [];
  let to: Target[] | null = null;
  for (;;) {
    const step = scaleTogether({ ...options, goals: to ?? options.goals, recipesFor }, held);
    if (!step) break;
    if (step.by) by.push(step.by);
    const before: Target[] = to ?? [];
    if (!to || step.to?.every((g, i) => g.rate >= before[i].rate)) to = step.to;
    if (!to || !step.held.length) break;
    step.held.forEach((id) => held.add(id));
  }
  return to || by.length ? { to, by } : null;
}

/**
 * The products that use a limited material keep their proportions, up to where the first one runs out.
 *
 * @param held products that can't grow any more
 */
function scaleTogether(
  { goals, have, imports, maxClock, recipesFor: recipesAt, adaptive }: ScaleOptions,
  held: Set<ItemId>,
) {
  const run = (g: Target[], recipes: RecipeChoice) => solve(g, recipes, imports, {}, maxClock).nodes;
  const limits = Object.keys(have);
  const use = (nodes: Nodes, id: ItemId) => takenOf(nodes, imports, id);
  const materials = (g: Target, recipes: RecipeChoice) => materialsOf(g, limits, recipes, imports, maxClock);
  const usedLimits = (nodes: Nodes) => limits.filter((id) => use(nodes, id) > 1e-9);
  /** How much more of a limited material is used than there is. Negative if some of each is left. */
  const excess = (nodes: Nodes) =>
    Math.max(
      ...limits
        .filter((id) => have[id] || use(nodes, id))
        .map((id) => ({ id, over: use(nodes, id) - have[id] }))
        // What has run out before is rounded, and that should stop nothing else.
        .map(({ id, over }) => (isInPlay(id) || over > ROUNDING ? over : -Infinity)),
    );
  const scarcest = (nodes: Nodes) =>
    usedLimits(nodes)
      .filter(isInPlay)
      .reduce<ItemId | null>(
        (most, id) => (most && use(nodes, most) / have[most] >= use(nodes, id) / have[id] ? most : id),
        null,
      );
  const fits = (g: Target[]) => {
    const nodes = run(g, recipesAt(g));
    return usedLimits(nodes).every((id) => use(nodes, id) <= have[id] + ROUNDING);
  };

  const first = recipesAt(goals);
  const scaled = goals.filter((g) => !held.has(g.id) && materials(g, first).length);
  if (!scaled.length) return null;
  const inPlay = new Set(scaled.flatMap((g) => materials(g, first)));
  const isInPlay = (id: ItemId) => !held.size || inPlay.has(id);
  const cap = Math.min(...scaled.map((g) => MAX_RATE / g.rate));
  const at = (factor: number) => goals.map((g) => (scaled.includes(g) ? { ...g, rate: g.rate * factor } : g));

  const deadline = Date.now() + (held.size ? MORE_SEARCH_MS : SEARCH_MS);
  let top = 0;
  const found: number[] = [];
  // The best recipes change with the amount, so every amount is tried again with the recipes it would really use.
  const look = (start: number) => {
    if (Date.now() > deadline + (top ? 0 : FIRST_LOOK_MS) || start > cap * 1.0001) return false;
    const recipes = recipesAt(at(start));
    const excessAt = (factor: number) => excess(run(at(factor), recipes));
    // Mostly, what is used grows along straight lines, so each step goes to where the current one would reach the limit.
    // Halving is for where that leads astray, such as when a by-product sets in.
    let factor = cap;
    let [low, high] = [0, cap];
    for (let i = 0; i < 40; i++) {
      const over = excessAt(factor);
      if (Math.abs(over) < 1e-9 || (over < 0 && factor === cap)) break;
      if (over > 0) high = factor;
      else low = factor;
      const slope = (over - excessAt(factor * 0.999)) / (factor * 0.001);
      const next = factor - over / slope;
      factor = next >= low && next <= high ? next : (low + high) / 2;
    }
    const better = [factor, low, factor * 0.99, factor * 0.96, factor * 0.9, start].find(
      (f) => f > top && f <= cap && fits(at(f)),
    );
    if (!better) return false;
    top = better;
    found.push(better);
    return true;
  };
  look(1);
  if (adaptive || !top) {
    [3, 10, 0.3, 0.1, 0.03, 0.01, 30, 100, 1000].forEach(look);
    for (let i = 0; i < 5; i++) if (![1.03, 1.15, 1.4, 2, 3].map((f) => look((top || 0.001) * f)).some(Boolean)) break;
  }

  // Whole hundredths where that still fits, because even rounding can change which recipes are best.
  const cut = (factor: number, digits: number) =>
    at(factor).map((g) =>
      scaled.some((x) => x.id === g.id) ? { ...g, rate: Math.floor(g.rate * 10 ** digits + 1e-6) / 10 ** digits } : g,
    );
  const candidates = found
    .reverse()
    .slice(0, 4)
    .flatMap((f) => [cut(f, 2), cut(f * 0.99, 2), cut(f * 0.97, 2), cut(f, 3), cut(f, 5)]);
  const to = candidates.find((g) => g.every((x) => x.rate > 0) && fits(g)) ?? null;
  const last = to ?? goals;
  const recipes = recipesAt(last);
  const by = to && top >= cap ? null : scarcest(run(last, recipes));
  return { to, by, held: by ? scaled.filter((g) => materials(g, recipes).includes(by)).map((g) => g.id) : [] };
}
