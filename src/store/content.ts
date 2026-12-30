import type { Game } from '../game/types';
import type { SavedPlan } from '../plan/content';
import type { Unlocked } from '../types';
import { applyChanges, changesBetween, type RecordChange, type Records } from './fields';
import type { Gear } from './Store';

export { isSame } from './fields';

/** What several tabs or people can change at once. */
export interface Content {
  plans: SavedPlan[];
  game: Game | null;
}
/** The same as sets of records. What belongs to no plan is a single one. */
export interface Sections {
  plans: Records;
  info: Records;
}
export const SECTIONS = ['plans', 'info'] as const;
/** The only record of `info`. */
export const ALL = 'all';

export const toSections = ({ plans, game }: Content): Sections => ({
  plans: Object.fromEntries(plans.map((p) => [p.id, p])),
  info: { [ALL]: { order: plans.map((p) => p.id), ...(game ? { game } : {}) } },
});
export const fromSections = ({ plans, info }: Sections): Content => {
  const { order = [], game = null } = (info[ALL] ?? {}) as { order?: string[]; game?: Game | null };
  // Someone else may have added a plan that the order doesn't know. Those come last.
  const ids = new Set([...order, ...Object.keys(plans).sort()]);
  return { plans: [...ids].flatMap((id) => (Object.hasOwn(plans, id) ? [plans[id] as SavedPlan] : [])), game };
};

export type ContentChanges = Record<(typeof SECTIONS)[number], Map<string, RecordChange>>;
export function contentChanges(before: Content, after: Content): ContentChanges {
  const [a, b] = [toSections(before), toSections(after)];
  return { plans: changesBetween(a.plans, b.plans), info: changesBetween(a.info, b.info) };
}

/**
 * Two tabs, or two people, can both have changed something since it was last read. This puts the changes made between
 * `before` and `after` into the other one, field by field.
 */
export function mergeContent(before: Content, after: Content, other: Content): Content {
  const changes = contentChanges(before, after);
  if (SECTIONS.every((s) => !changes[s].size)) return other;
  const now = toSections(other);
  return fromSections({ plans: applyChanges(changes.plans, now.plans), info: applyChanges(changes.info, now.info) });
}

/** The same for a single plan. */
export function mergePlan(before: SavedPlan, after: SavedPlan, other: SavedPlan): SavedPlan {
  const changes = changesBetween({ plan: before }, { plan: after });
  return changes.size ? applyChanges<{ plan: SavedPlan }>(changes, { plan: other }).plan : other;
}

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
  overlap: before.overlap === after.overlap ? other.overlap : after.overlap,
});
