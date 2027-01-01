import { DEFAULT_RECIPE, isRaw, isUnpackaging, lockedIn, POWER, RECIPES_BY_ITEM } from './catalog';
import { MAX_RATE } from './format';
import { isBroughtIn, solve } from './solver';
import type { Incoming, ItemId, Objective, PlanNode, Rates, RecipeChoice, Target, Unlocked } from '../types';

const MAX_PASSES = 8;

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
  /** What runs out first. */
  by: ItemId | null;
}

const FIRST_LOOK_MS = 2500;
const SEARCH_MS = 900;

/**
 * How far the raw materials and imports at hand stretch. Products that share a limited material keep their proportions, the others
 * stay as they are. Returns null when no product uses a limited material.
 */
export function scaleToSupply({
  goals,
  have,
  imports,
  maxClock,
  recipesFor,
  adaptive,
}: ScaleOptions): ScaleResult | null {
  type Nodes = Record<ItemId, PlanNode>;
  const run = (g: Target[], recipes: RecipeChoice, from = imports) => solve(g, recipes, from, {}, maxClock).nodes;
  const known = new Map<string, RecipeChoice>();
  const recipesAt = (g: Target[]) => {
    const key = g.map((x) => x.rate).join();
    const recipes = known.get(key) ?? recipesFor(g);
    known.set(key, recipes);
    return recipes;
  };
  const limits = Object.keys(have);
  const use = (nodes: Nodes, id: ItemId) => {
    if (isBroughtIn(imports, id)) return nodes[id]?.brought ?? 0;
    return nodes[id]?.made ? 0 : (nodes[id]?.rate ?? 0);
  };
  const usedLimits = (nodes: Nodes) => limits.filter((id) => use(nodes, id) > 1e-9);
  /** How much more of a limited material is used than there is. Negative if some of each is left. */
  const excess = (nodes: Nodes) =>
    Math.max(...limits.filter((id) => have[id] || use(nodes, id)).map((id) => use(nodes, id) - have[id]));
  const scarcest = (nodes: Nodes) =>
    usedLimits(nodes).reduce<ItemId | null>(
      (most, id) => (most && use(nodes, most) / have[most] >= use(nodes, id) / have[id] ? most : id),
      null,
    );
  const fits = (g: Target[]) => {
    const nodes = run(g, recipesAt(g));
    return usedLimits(nodes).every((id) => use(nodes, id) <= have[id] + 0.005);
  };

  const first = recipesAt(goals);
  // What only partly comes in could cover each product alone, but not all of them.
  const whole: Incoming = {};
  Object.keys(imports).forEach((id) => isBroughtIn(imports, id) && (whole[id] = true));
  const scaled = goals.filter((g) => usedLimits(run([g], first, whole)).length);
  if (!scaled.length) return null;
  const cap = Math.min(...scaled.map((g) => MAX_RATE / g.rate));
  const at = (factor: number) => goals.map((g) => (scaled.includes(g) ? { ...g, rate: g.rate * factor } : g));

  const deadline = Date.now() + SEARCH_MS;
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
  return { to, by: to && top >= cap ? null : scarcest(run(last, recipesAt(last))) };
}
