import { DEFAULT_RECIPE } from '../core/catalog';
import { findBestRecipes } from '../core/optimizer';
import type { ItemId, Pace, RecipeChoice, Target, Unlocked } from '../types';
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

/** The recipes a plan is made with. The automatic choices depend on what the player has unlocked. */
export const recipesFor = (plan: Choices, targets: Target[], owned: Unlocked): RecipeChoice => {
  if (plan.preset === 'custom') return plan.rec;
  return plan.preset === 'standard' ? {} : findBestRecipes(targets, incomingOf(plan), owned, plan.preset, plan.speed);
};
