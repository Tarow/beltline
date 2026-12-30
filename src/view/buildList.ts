import { itemIcon, itemName } from '../core/catalog';
import { countOf, formatAmount, nounFor } from '../core/format';
import { isBroughtIn, TINY } from '../core/solver';
import type { ItemId, Rates } from '../types';
import type { MinedItem, MiningMachines } from '../map/mining';
import { BUILD_COSTS, STACK_SIZES } from '../data/buildCosts';
import type { PlannerState } from '../planner/state';
import { label, lanesText, originText, shortageText, type ViewContext } from './context';
import {
  isMiningBuilt,
  nodeLacks,
  miningMachinesText,
  miningStepText,
  remainingMining,
  shardsOf,
  toggleMiningBuilt,
} from './mining';
import { readersOf, saidOf } from './people';
import { isBuilt, remaining, stepText, toggleBuilt } from './progress';

const SHARD = 'powershard';

/** The checklist for building the factory in the game. */
export function buildBuildList(ctx: ViewContext, selectPart: (id: ItemId) => void) {
  const { state, solution, nodes, layout, narrow, open, mining } = ctx;
  // From the ore on. In one column of the chart, what is brought in comes before what is made.
  const inOrder = solution.order
    .slice()
    .sort((a, b) => layout.column[a] - layout.column[b] || Number(!!nodes[a].made) - Number(!!nodes[b].made));
  const steps = inOrder.filter((id) => nodes[id].made);
  const sources = inOrder.filter((id) => (!nodes[id].made && nodes[id].rate > TINY) || nodes[id].brought > TINY);
  const minedBy = new Map(mining.items.map((m) => [m.id, m]));
  const mined = sources.flatMap((id) => minedBy.get(id) ?? []);
  const done = [...steps.map((id) => isBuilt(ctx, nodes[id])), ...mined.map((m) => isMiningBuilt(ctx, m))].filter(
    Boolean,
  ).length;
  const total = steps.length + mined.length;

  /** Raw materials can be dug up here and come in as well. */
  const extra = (id: ItemId) => (isBroughtIn(ctx.imports, id) ? 0 : nodes[id].brought);
  return {
    doneText: `${done} of ${total} built`,
    donePercent: total ? Math.round((done / total) * 100) : 0,
    carry: buildCarryList(ctx, mined, steps),
    sourcesTitle: sources.some((id) => state.bring[id]) ? 'Mine or bring in first' : 'Mine first',
    sources: sources.map((id) => {
      const machines = minedBy.get(id);
      return {
        ...label(id),
        rate: `${formatAmount(nodes[id].made ? nodes[id].brought : nodes[id].rate + extra(id))}/min`,
        what: machines ? miningStepText(ctx, machines) : '',
        shortage: shortageText(ctx, id) || nodeShortageText(ctx, id),
        isBuilt: !!machines && isMiningBuilt(ctx, machines),
        readers: readersOf(ctx, id),
        saidReaders: saidOf(readersOf(ctx, id)),
        toggle: machines ? () => toggleMiningBuilt(ctx, machines) : null,
        open: () => selectPart(id),
      };
    }),
    steps: steps.map((id) => ({
      ...label(id),
      rate: `${formatAmount(nodes[id].rate)}${narrow ? '/min' : ' a minute'}`,
      what: stepText(ctx, nodes[id]) || originText(ctx, id),
      isBuilt: isBuilt(ctx, nodes[id]),
      isOpen: open === id,
      readers: readersOf(ctx, id),
      saidReaders: saidOf(readersOf(ctx, id)),
      toggle: () => toggleBuilt(ctx, id),
      open: () => selectPart(id),
      needs: Object.entries(nodes[id].ins).map(([k, rate]) => ({
        icon: itemIcon(k),
        label: `${formatAmount(rate)} ${itemName(k)}`,
        amount: formatAmount(rate),
        lanes: lanesText(ctx, k, rate),
      })),
    })),
  };
}

/** What to do when the nodes on the map give too little. */
const nodeShortageText = (ctx: ViewContext, id: ItemId) => {
  const { state, nodeUse } = ctx;
  const lack = nodeLacks(nodeUse).find((l) => l.id === id);
  if (!lack) return '';
  const why = state.site?.auto ? 'not enough free nodes' : 'select more nodes';
  return `${formatAmount(lack.rate)} short, ${why}`;
};

const addTo = (total: Rates, item: ItemId, amount: number) => {
  if (amount) total[item] = (total[item] ?? 0) + amount;
};

/** One line of the checklist: what it takes in all, and what is still missing. */
interface Job {
  isDone: boolean;
  all: Omit<MiningMachines, 'shards'>[];
  allShards: number;
  left: Omit<MiningMachines, 'shards'>[];
  leftShards: number;
  /** "For 3 Constructors making Screws." */
  purpose: string;
}
const miningJob = (ctx: ViewContext, mined: MinedItem): Job => {
  const { machines, shards } = remainingMining(ctx, mined);
  const missing = machines.map(miningMachinesText).join(' and ');
  return {
    isDone: isMiningBuilt(ctx, mined),
    all: mined.machines,
    allShards: shardsOf(mined),
    left: machines,
    leftShards: shards,
    purpose: missing
      ? `For ${missing} on ${itemName(mined.id)}.`
      : `For the machines on ${itemName(mined.id)} that already stand.`,
  };
};
const stepJob = (ctx: ViewContext, id: ItemId): Job => {
  const { nodes } = ctx;
  const { machines, shards } = remaining(ctx, nodes[id]);
  const { count, shards: shardsEach, recipe } = nodes[id].made!;
  const { machine } = recipe;
  return {
    isDone: isBuilt(ctx, nodes[id]),
    all: [{ machine, count }],
    allShards: count * shardsEach,
    left: [{ machine, count: machines }],
    leftShards: shards,
    purpose: machines
      ? `For ${countOf(machines, machine)} making ${itemName(id)}.`
      : `For the ${nounFor(count, machine)} making ${itemName(id)} that already stand.`,
  };
};
const partsFor = (jobs: { machines: Omit<MiningMachines, 'shards'>[]; shards: number }[]) => {
  const total: Rates = {};
  jobs.forEach(({ machines, shards }) => {
    machines.forEach(({ machine, count }) =>
      Object.entries(BUILD_COSTS[machine]).forEach(([item, q]) => addTo(total, item, q * count)),
    );
    addTo(total, SHARD, shards);
  });
  return total;
};

/** Parts to carry for the machines that still have to be built. */
function buildCarryList(ctx: ViewContext, mined: MinedItem[], steps: ItemId[]) {
  const { planner, state } = ctx;
  const onlyNext = state.carryView === 'next';
  const jobs = [...mined.map((m) => miningJob(ctx, m)), ...steps.map((id) => stepJob(ctx, id))];
  const left = jobs.filter((job) => !job.isDone);
  const need = partsFor((onlyNext ? left.slice(0, 1) : left).map((j) => ({ machines: j.left, shards: j.leftShards })));
  // Ordered by what the whole plan takes, and finished parts stay listed, so ticking a step moves nothing.
  const whole = partsFor(jobs.map((j) => ({ machines: j.all, shards: j.allShards })));
  const items = Object.keys(whole)
    .filter((k) => !onlyNext || need[k])
    .sort((a, b) => whole[b] / STACK_SIZES[b] - whole[a] / STACK_SIZES[a]);
  const slots = items.reduce((sum, k) => sum + Math.ceil((need[k] ?? 0) / STACK_SIZES[k]), 0);

  const explain = () => {
    if (!left.length) return 'Everything here is built.';
    const extra = 'Belts, pipes and power poles are extra.';
    if (onlyNext) return `${left[0].purpose} ${extra}`;
    const isGuess = mined.some((m) => m.isEstimate && !isMiningBuilt(ctx, m));
    if (!isGuess) return extra;
    return state.site
      ? `Where no node is selected, miners are counted for normal ones. ${extra}`
      : `Miners are counted for normal nodes until you place the factory on the map. ${extra}`;
  };
  const choice = (view: PlannerState['carryView'], name: string) => ({
    name,
    isOn: state.carryView === view,
    pick: () => planner.setState({ carryView: view }),
  });
  return {
    isOpen: state.carryOpen,
    toggle: () => planner.setState({ carryOpen: !state.carryOpen }),
    summary: left.length ? `${formatAmount(slots)} inventory ${nounFor(slots, 'slot')}` : 'Nothing left',
    choices: [choice('all', 'Everything left'), choice('next', 'Next step')],
    isShort: onlyNext,
    items: items.map((k) => ({ ...label(k), amount: formatAmount(need[k] ?? 0), isDone: !need[k] })),
    note: explain(),
  };
}
