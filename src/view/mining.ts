import type { MinedItem, MiningMachines } from '../map/mining';
import { countOf } from '../core/format';
import type { NodeUse } from '../planner/Planner';
import { NOTICEABLE } from '../game/flows';
import { percent, type ViewContext } from './context';
import type { Built } from './progress';

/** "3 Miners Mk.2". */
export const miningMachinesText = ({ count, machine }: Pick<MiningMachines, 'count' | 'machine'>) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? machine : machine.replace(/(Miner|Extractor|Pressurizer)/, '$1s')}`;

/** "3 Miners Mk.2 at 83%", or "About 3" without nodes to go by. */
export const minedText = ({ machines, clock, isEstimate }: MinedItem) =>
  `${isEstimate ? 'About ' : ''}${machines.map(miningMachinesText).join(', ')} at ${percent(clock)}`;

export const shardsOf = ({ machines }: Pick<MinedItem, 'machines'>) =>
  machines.reduce((sum, m) => sum + m.count * m.shards, 0);
const SEPARATOR = ', ';

/** What is still missing. */
interface LeftToMine {
  /** How many of each kind of machine stand, in the order of the plan. */
  counts: number[];
  machines: Omit<MiningMachines, 'shards'>[];
  shards: number;
}
/** What is still missing, and how many of each kind of machine stand already. */
export const remainingMining = ({ state }: Built, mined: MinedItem): LeftToMine => {
  const { id, machines } = mined;
  const step = state.built[id];
  const names = typeof step === 'object' ? step.m.split(SEPARATOR) : [];
  const counts = machines.map(({ machine }) =>
    typeof step === 'object' && names.includes(machine) ? (step.c?.[names.indexOf(machine)] ?? 0) : 0,
  );
  // Shards can't be counted on in machines that make way for another kind.
  const shards = typeof step === 'object' && counts.some(Boolean) ? step.s : 0;
  return {
    counts,
    machines: machines
      .map(({ machine, count }, i) => ({ machine, count: Math.max(0, count - counts[i]) }))
      .filter((m) => m.count),
    shards: Math.max(0, shardsOf(mined) - shards),
  };
};
/** What the nodes of a plan don't give. */
export const nodeLacks = ({ lacks }: Pick<NodeUse, 'lacks'>) => lacks.filter(({ rate }) => rate > NOTICEABLE);
export const isMiningBuilt = (ctx: Built, mined: MinedItem) => {
  const { machines, shards } = remainingMining(ctx, mined);
  return !machines.length && !shards;
};
export const toggleMiningBuilt = (ctx: ViewContext, mined: MinedItem) => {
  const { planner, state } = ctx;
  const built = { ...state.built };
  if (isMiningBuilt(ctx, mined)) delete built[mined.id];
  else {
    const c = mined.machines.map((m) => m.count);
    const n = c.reduce((a, b) => a + b, 0);
    built[mined.id] = { n, m: mined.machines.map((m) => m.machine).join(SEPARATOR), s: shardsOf(mined), c };
  }
  planner.change({ built });
};

/** "3 Miners Mk.2 at 83%", or what is left to do once some of them stand. */
export const miningStepText = (ctx: Built, mined: MinedItem) => {
  const left = remainingMining(ctx, mined);
  const { counts } = left;
  if (!counts.some(Boolean) || isMiningBuilt(ctx, mined)) return minedText(mined);
  if (!left.machines.length) return `Add ${countOf(left.shards, 'power shard')}`;
  if (mined.machines.length > 1) return `Add ${left.machines.map(miningMachinesText).join(' and ')}`;
  return `${counts[0]} of ${miningMachinesText(mined.machines[0])} built`;
};
