import { isMiner, type Machines, type Mining } from '../map/mining';
import type { ItemId, PlanNode, Solution } from '../types';
import type { BuiltStep } from './content';

/** What has to be built for a part. Miners have no recipe. */
export interface Step {
  id: ItemId;
  recipe?: string;
  machines: Machines[];
}
export type Built = Record<ItemId, BuiltStep>;

/** Null if the part isn't made here. */
export const stepOf = ({ id, made }: PlanNode): Step | null =>
  made && {
    id,
    recipe: made.recipe.name,
    machines: [{ machine: made.recipe.machine, count: made.count, shards: made.shards }],
  };
/** Everything that has to be built for a plan. */
export const stepsOf = ({ order, nodes }: Solution, mining: Mining): Step[] => [
  ...mining.items,
  ...order.flatMap((id) => stepOf(nodes[id]) ?? []),
];

export const shardsOf = ({ machines }: Pick<Step, 'machines'>) =>
  machines.reduce((sum, m) => sum + m.count * m.shards, 0);

/** How many of each kind of machine that a step needs stand already, and the power shards in all of them together. */
const countStanding = (step: Step, built: BuiltStep) => {
  const left = built.machines.map((m) => ({ ...m }));
  const take = ({ machine, count }: Machines) => {
    const same = left.filter((m) => m.machine === machine);
    // A better miner does for a weaker one.
    const better = left.filter((m) => isMiner(machine) && isMiner(m.machine) && m.machine > machine);
    const standing = { count: 0, shards: 0 };
    [...same, ...better].forEach((m) => {
      const taken = Math.min(m.count, count - standing.count);
      // The shards of machines that are too many now can go into the others.
      standing.shards += m.shards * (taken && m.count);
      standing.count += taken;
      m.count -= taken;
    });
    return standing;
  };
  // The best ones first, so that they aren't used up for the others.
  return step.machines.toReversed().map(take).reverse();
};

/** What is still missing, and how many of each kind of machine stand already. */
export const remaining = (built: Built, step: Step) => {
  const standing = countStanding(step, built[step.id] ?? { machines: [] });
  return {
    counts: standing.map((s) => s.count),
    machines: step.machines
      .map(({ machine, count }, i) => ({ machine, count: Math.max(0, count - standing[i].count) }))
      .filter((m) => m.count),
    shards: Math.max(0, shardsOf(step) - standing.reduce((sum, s) => sum + s.shards, 0)),
  };
};

export const isBuilt = (built: Built, step: Step) => {
  const { machines, shards } = remaining(built, step);
  return built[step.id]?.recipe === step.recipe && !machines.length && !shards;
};

/** The same with these steps built the way they are planned now. */
export const withBuilt = (built: Built, steps: Step[]): Built => ({
  ...built,
  ...Object.fromEntries(steps.map(({ id, recipe, machines }) => [id, { ...(recipe && { recipe }), machines }])),
});

export interface Progress {
  done: number;
  total: number;
  /** Whether anything was ever ticked. Otherwise nobody keeps track. */
  isTracked: boolean;
}
export const progressOf = (built: Built, steps: Step[]): Progress => ({
  done: steps.filter((step) => isBuilt(built, step)).length,
  total: steps.length,
  isTracked: Object.keys(built).length > 0,
});
