import type { SavedPlan } from '../plan/content';
import type { Unlocked } from '../types';
import { applyChanges, changesBetween, isSame, type Records } from './fields';
import type { Gear } from './gear';
import type { WorldContent } from './world';

const byId = (plans: SavedPlan[]): Record<string, SavedPlan> => Object.fromEntries(plans.map((p) => [p.id, p]));
export const orderOf = (plans: SavedPlan[]) => plans.map((p) => p.id);
/** Someone else may have added a plan that the order doesn't know. Those come last. */
export const inOrder = (plans: Records, order: string[]) =>
  [...new Set([...order, ...Object.keys(plans).sort()])].flatMap((id) =>
    Object.hasOwn(plans, id) ? [plans[id] as SavedPlan] : [],
  );

export const planChanges = (before: SavedPlan[], after: SavedPlan[]) => changesBetween(byId(before), byId(after));

/**
 * Two tabs, or two people, can both have changed something since it was last read. This puts the changes made between
 * `before` and `after` into the other plans, field by field.
 */
export function mergePlanLists(before: SavedPlan[], after: SavedPlan[], other: SavedPlan[]): SavedPlan[] {
  const changes = planChanges(before, after);
  const isMoved = !isSame(orderOf(before), orderOf(after));
  if (!changes.size && !isMoved) return other;
  return inOrder(applyChanges(changes, byId(other)), orderOf(isMoved ? after : other));
}

/** The same for a single plan, or for what was kept of one. */
export function mergeFields<T extends object>(before: T, after: T, other: T): T {
  const changes = changesBetween({ record: before }, { record: after });
  return changes.size ? applyChanges<{ record: T }>(changes, { record: other }).record : other;
}
export const mergePlan = mergeFields<SavedPlan>;

/** The same for what is unlocked. */
export const mergeUnlocked = (before: Unlocked, after: Unlocked, other: Unlocked): Unlocked => {
  if (before === after) return other;
  const result = { ...other };
  Object.keys(before).forEach((name) => {
    if (!after[name]) delete result[name];
  });
  Object.keys(after).forEach((name) => {
    if (after[name] && !before[name]) result[name] = 1;
  });
  return result;
};
export const mergeGear = (before: Gear, after: Gear, other: Gear): Gear => ({
  belt: before.belt === after.belt ? other.belt : after.belt,
  pipe: before.pipe === after.pipe ? other.pipe : after.pipe,
  miner: before.miner === after.miner ? other.miner : after.miner,
});
/** Puts what changed between `before` and `after` into the other one. */
export const mergeContent = (before: WorldContent, after: WorldContent, other: WorldContent): WorldContent => ({
  plans: mergePlanLists(before.plans, after.plans, other.plans),
  owned: mergeUnlocked(before.owned, after.owned, other.owned),
  gear: mergeGear(before.gear, after.gear, other.gear),
});
