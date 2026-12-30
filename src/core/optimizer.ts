import { DEFAULT_RECIPE, isRaw, isUnpackaging, RECIPES_BY_ITEM } from './catalog';
import { MAX_RATE } from './format';
import { solve } from './solver';
import type { Incoming, ItemId, Objective, PlanNode, Rates, RecipeChoice, Solution, Target, Unlocked } from '../types';

const MAX_PASSES = 8;

/**
 * Finds the unlocked recipes that need the fewest machines, or the least raw material. Swaps one recipe at a time and
 * keeps what helps, until a whole pass changes nothing.
 */
export function findBestRecipes(
  goals: Target[],
  imports: Incoming,
  owned: Unlocked,
  objective: Objective,
  maxClock = 1,
) {
  const recipes: RecipeChoice = {};
  let current = solve(goals, recipes, imports, {}, maxClock);
  // A few parts only have an alternate recipe. Never start using one that isn't unlocked.
  const lockedIn = (t: Solution) =>
    t.order.filter((id) => {
      const recipe = t.nodes[id].made?.recipe;
      return recipe?.alt && !owned[recipe.name];
    });
  const unavoidable = lockedIn(current);
  for (let improved = true, pass = 0; improved && pass < MAX_PASSES; pass++) {
    improved = false;
    current.order
      .slice()
      .reverse()
      .forEach((id) => {
        if (!RECIPES_BY_ITEM[id] || isRaw(id) || !current.nodes[id]?.made) return;
        RECIPES_BY_ITEM[id].forEach((recipe) => {
          if ((recipe.alt && !owned[recipe.name]) || isUnpackaging(recipe)) return;
          const before = recipes[id];
          if ((before || DEFAULT_RECIPE[id]) === recipe) return;
          recipes[id] = recipe;
          const next = solve(goals, recipes, imports, {}, maxClock);
          if (
            !next.loops &&
            next[objective] < current[objective] - 1e-6 &&
            lockedIn(next).every((k) => unavoidable.includes(k))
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
 * How far the raw materials at hand stretch. Products that share a limited material keep their proportions, the others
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
  const run = (g: Target[], recipes: RecipeChoice) => solve(g, recipes, imports, {}, maxClock).nodes;
  const known = new Map<string, RecipeChoice>();
  const recipesAt = (g: Target[]) => {
    const key = g.map((x) => x.rate).join();
    const recipes = known.get(key) ?? recipesFor(g);
    known.set(key, recipes);
    return recipes;
  };
  const limits = Object.keys(have);
  const usedLimits = (nodes: Nodes) => limits.filter((id) => nodes[id] && !nodes[id].made && nodes[id].rate > 1e-9);
  /** How much of each limited material is used, the scarcest first. 1 is all of it. */
  const load = (nodes: Nodes) =>
    usedLimits(nodes)
      .map((id): [ItemId, number] => [id, nodes[id].rate / have[id]])
      .sort((a, b) => b[1] - a[1]);
  const fits = (g: Target[]) => {
    const nodes = run(g, recipesAt(g));
    return usedLimits(nodes).every((id) => nodes[id].rate <= have[id] + 0.005);
  };

  const first = recipesAt(goals);
  const scaled = goals.filter((g) => usedLimits(run([g], first)).length);
  if (!scaled.length) return null;
  const cap = Math.min(...scaled.map((g) => MAX_RATE / g.rate));
  const at = (factor: number) => goals.map((g) => (scaled.includes(g) ? { ...g, rate: g.rate * factor } : g));

  const deadline = Date.now() + SEARCH_MS;
  let top = 0;
  let scarcest: ItemId | null = null;
  const found: number[] = [];
  // The best recipes change with the amount, so every amount is tried again with the recipes it would really use.
  const look = (start: number) => {
    if (Date.now() > deadline + (top ? 0 : FIRST_LOOK_MS) || start > cap * 1.0001) return false;
    const recipes = recipesAt(at(start));
    let factor = start;
    for (let i = 0; i < 12; i++) {
      const heaviest = load(run(at(factor), recipes))[0];
      if (!heaviest) {
        factor = cap;
        break;
      }
      const [id, share] = heaviest;
      if (!Number.isFinite(share)) {
        factor = 0;
        scarcest ??= id;
        break;
      }
      if (Math.abs(share - 1) < 1e-10) break;
      factor = Math.min(cap, factor / share);
    }
    const better = [factor, factor * 0.99, factor * 0.96, factor * 0.9, start].find(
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
  if (to) scarcest = top >= cap ? null : (load(run(to, recipesAt(to)))[0]?.[0] ?? null);
  return { to, by: scarcest };
}
