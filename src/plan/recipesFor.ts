import { findBestRecipes } from '../core/optimizer';
import type { RecipeChoice, Target, Unlocked } from '../types';
import { type PlanContent, incomingOf } from './content';

type Choices = Pick<PlanContent, 'preset' | 'rec' | 'bring' | 'partly' | 'speed'>;

/** The recipes a plan is made with. The automatic choices depend on what the player has unlocked. */
export const recipesFor = (plan: Choices, targets: Target[], owned: Unlocked): RecipeChoice => {
  if (plan.preset === 'custom') return plan.rec;
  return plan.preset === 'standard' ? {} : findBestRecipes(targets, incomingOf(plan), owned, plan.preset, plan.speed);
};
