import { DEFAULT_RECIPE, POWER } from '../core/catalog';
import { findBestRecipes } from '../core/optimizer';
import { solve } from '../core/solver';
import type { ItemId, Pace, RecipeChoice, Solution, Target, Unlocked } from '../types';
import { type PlanContent, incomingOf } from './content';

type Choices = Pick<PlanContent, 'preset' | 'rec' | 'bring' | 'partly' | 'speed'>;

/** Only the recipes that differ from the usual ones. */
export const swappedIn = (recipes: RecipeChoice): RecipeChoice =>
  Object.fromEntries(Object.entries(recipes).filter(([id, r]) => r && r !== DEFAULT_RECIPE[id]));

/** What is left of the speeds with other recipes. Each was set for the machines of the one before. */
export const paceWith = (after: RecipeChoice, before: RecipeChoice, pace: Pace): Pace => {
  const recipeOf = (recipes: RecipeChoice, id: ItemId) => recipes[id] ?? DEFAULT_RECIPE[id];
  return Object.fromEntries(Object.entries(pace).filter(([id]) => recipeOf(after, id) === recipeOf(before, id)));
};

/** The fuel for power, which stays whatever the rest is made with. */
export const fuelOf = (rec: RecipeChoice): RecipeChoice => (rec[POWER] ? { [POWER]: rec[POWER] } : {});
/** Whether someone mixed these recipes by hand. A fuel alone is no mix. */
export const isMix = (rec: RecipeChoice) => Object.keys(rec).some((id) => id !== POWER);

/** The recipes a plan is made with. The automatic choices depend on what the player has unlocked. */
export const recipesFor = (plan: Choices, targets: Target[], owned: Unlocked): RecipeChoice => {
  if (plan.preset === 'custom') return plan.rec;
  const fuel = fuelOf(plan.rec);
  if (plan.preset === 'standard') return fuel;
  return findBestRecipes(targets, incomingOf(plan), owned, plan.preset, plan.speed, fuel);
};

/** Whether both make everything the same way. */
export const hasSameRecipes = (a: Solution, b: Solution) =>
  Object.values(a.nodes).every((n) => n.made?.recipe === b.nodes[n.id]?.made?.recipe);

/** What a plan is set to once these recipes are picked by hand: the automatic choice that comes to the same, or a mix. */
export const presetFor = (
  plan: Choices,
  rec: RecipeChoice,
  targets: Target[],
  owned: Unlocked,
): Pick<PlanContent, 'preset' | 'rec'> => {
  if (!isMix(rec)) return { preset: 'standard', rec };
  const solutionOf = (recipes: RecipeChoice) => solve(targets, recipes, incomingOf(plan));
  const picked = solutionOf(rec);
  const preset = (['standard', 'ore', 'machines'] as const).find((p) =>
    hasSameRecipes(solutionOf(recipesFor({ ...plan, rec, preset: p }, targets, owned)), picked),
  );
  return preset ? { preset, rec: fuelOf(rec) } : { preset: 'custom', rec };
};
