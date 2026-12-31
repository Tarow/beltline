import type { ItemId, PlanNode } from '../types';
import { countOf } from '../core/format';
import { isMiner, isSamePlace, type Machines } from '../map/mining';
import type { BuiltStep } from '../plan/content';
import type { PlannerState } from '../planner/state';
import type { ViewContext } from './context';

/** What has to be built for a part. Miners have no recipe. */
export interface Step {
  id: ItemId;
  recipe?: string;
  machines: Machines[];
}
/** What it takes to tell how far a plan is built. */
export interface Built {
  state: Pick<PlannerState, 'built'>;
}

/** Null if the part isn't made here. */
export const stepOf = ({ id, made }: PlanNode): Step | null =>
  made && {
    id,
    recipe: made.recipe.name,
    machines: [{ machine: made.recipe.machine, count: made.count, shards: made.shards }],
  };

export const shardsOf = ({ machines }: Pick<Step, 'machines'>) =>
  machines.reduce((sum, m) => sum + m.count * m.shards, 0);

/** How many of each kind of machine that a step needs stand already, and the power shards in all of them together. */
const countStanding = (step: Step, built: BuiltStep) => {
  const left = built.machines.map((m) => ({ ...m }));
  const take = ({ machine, count, nodes }: Machines) => {
    const same = left.filter((m) => m.machine === machine);
    // A better miner does for a weaker one.
    const better = left.filter((m) => isMiner(machine) && isMiner(m.machine) && m.machine > machine);
    const standing = { count: 0, shards: 0 };
    [...same, ...better].forEach((m) => {
      const inPlace = m.nodes && nodes?.filter((i) => m.nodes!.some((k) => isSamePlace(machine, i, k))).length;
      const taken = inPlace ?? Math.min(m.count, count - standing.count);
      // Without a place, the shards of machines that are too many now can go into the others.
      standing.shards += m.shards * (inPlace ?? (taken && m.count));
      standing.count += taken;
      m.count -= taken;
    });
    return standing;
  };
  // The best ones first, so that they aren't used up for the others.
  return step.machines.toReversed().map(take).reverse();
};

/** What is still missing, and how many of each kind of machine stand already. */
export const remaining = ({ state }: Built, step: Step) => {
  const standing = countStanding(step, state.built[step.id] ?? { machines: [] });
  return {
    counts: standing.map((s) => s.count),
    machines: step.machines
      .map(({ machine, count }, i) => ({ machine, count: Math.max(0, count - standing[i].count) }))
      .filter((m) => m.count),
    shards: Math.max(0, shardsOf(step) - standing.reduce((sum, s) => sum + s.shards, 0)),
  };
};

export const isBuilt = (ctx: Built, step: Step) => {
  const { machines, shards } = remaining(ctx, step);
  return ctx.state.built[step.id]?.recipe === step.recipe && !machines.length && !shards;
};

export const toggleBuilt = (ctx: ViewContext, step: Step) => {
  const { id, recipe, machines } = step;
  const built = { ...ctx.state.built };
  if (isBuilt(ctx, step)) delete built[id];
  else built[id] = { ...(recipe && { recipe }), machines };
  ctx.planner.change({ built });
};

/** What is left to do once some of the machines stand, and `whole` before that. */
export const stepText = (ctx: Built, step: Step, whole: string) => {
  const { state } = ctx;
  const { counts, machines, shards } = remaining(ctx, step);
  if (!counts.some(Boolean) || isBuilt(ctx, step)) return whole;
  const missing = () => {
    if (!machines.length) return shards ? `Add ${countOf(shards, 'power shard')}` : '';
    if (counts.length > 1) return `Add ${machines.map((m) => countOf(m.count, m.machine)).join(' and ')}`;
    return `${counts[0]} of ${countOf(step.machines[0].count, step.machines[0].machine)} built`;
  };
  if (state.built[step.id].recipe === step.recipe) return missing();
  return missing() ? `${missing()}, switch to ${step.recipe}` : `Switch to ${step.recipe}`;
};
