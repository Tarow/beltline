import type { ItemId, PlanNode } from '../types';
import { countOf } from '../core/format';
import type { PlannerState } from '../planner/state';
import { machinesText, percent, type ViewContext } from './context';

/** Machines of a step, and the power shards in all of them together. */
interface Machines {
  machines: number;
  shards: number;
}
/** What it takes to tell how far a plan is built. */
export interface Built {
  state: Pick<PlannerState, 'built'>;
}

/** How many machines of a step stand already, and the power shards in them. Another kind of machine doesn't count. */
export const standing = ({ state }: Built, { id, made }: PlanNode): Machines => {
  const step = state.built[id];
  if (!step || !made) return { machines: 0, shards: 0 };
  if (typeof step === 'number') return { machines: step, shards: step * made.shards };
  return step.m === made.recipe.machine ? { machines: step.n, shards: step.s } : { machines: 0, shards: 0 };
};

/** What is still to do for a step. */
export const remaining = (ctx: Built, node: PlanNode): Machines => {
  if (!node.made) return { machines: 0, shards: 0 };
  const done = standing(ctx, node);
  const { count, shards } = node.made;
  return {
    machines: Math.max(0, count - done.machines),
    shards: Math.max(0, count * shards - done.shards),
  };
};

export const isBuilt = (ctx: Built, node: PlanNode) => {
  const left = remaining(ctx, node);
  return !!node.made && !left.machines && !left.shards;
};

export const toggleBuilt = (ctx: ViewContext, id: ItemId) => {
  const { planner, state, nodes } = ctx;
  const { made } = nodes[id];
  if (!made) return;
  const built = { ...state.built };
  if (isBuilt(ctx, nodes[id])) delete built[id];
  else built[id] = { n: made.count, m: made.recipe.machine, s: made.count * made.shards };
  planner.change({ built });
};

/** "3 Constructors at 80%", or what is left to do. */
export const stepText = (ctx: ViewContext, node: PlanNode) => {
  const { made } = node;
  if (!made) return '';
  const done = standing(ctx, node);
  const left = remaining(ctx, node);
  if (done.machines && left.machines) return `${done.machines} of ${machinesText(made)} built`;
  if (done.machines && left.shards) return `Add ${countOf(left.shards, 'power shard')}`;
  const clock = ctx.narrow && Math.abs(made.clock - 1) < 5e-4 ? '' : ` at ${percent(made.clock)}`;
  const shards = made.shards ? `, ${countOf(made.shards, 'shard')} each` : '';
  return machinesText(made) + clock + shards;
};
