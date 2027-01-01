import { itemIcon, itemName, POWER } from '../core/catalog';
import { countOf, formatAmount, nounFor } from '../core/format';
import { TINY } from '../core/solver';
import type { ItemId, Rates, Solution } from '../types';
import { BUILD_COSTS, STACK_SIZES } from '../data/buildCosts';
import type { Machines } from '../map/mining';
import {
  changedMachinesText,
  inputRate,
  label,
  lanesText,
  originText,
  pacedText,
  rateText,
  shortageText,
  unitOf,
  wasText,
  type ViewContext,
} from './context';
import { minedText, nodeLacks } from './mining';
import { readersOf, saidOf } from './people';
import { isBuilt, remaining, shardsOf, stepOf, stepsOf, withBuilt, type Step } from '../plan/progress';
import { stepText, toggleBuilt } from './progress';

const SHARD = 'powershard';

/** The checklist for building the factory in the game. */
export function buildBuildList(ctx: ViewContext, selectPart: (id: ItemId) => void) {
  const { planner, state, solution, nodes, layout, narrow, open, mining } = ctx;
  // From the ore on. In one column of the chart, what is imported comes before what is made.
  const inOrder = solution.order
    .slice()
    .sort((a, b) => layout.column[a] - layout.column[b] || Number(!!nodes[a].made) - Number(!!nodes[b].made));
  const steps = inOrder.flatMap((id) => stepOf(nodes[id]) ?? []);
  const sources = inOrder.filter((id) => (!nodes[id].made && nodes[id].rate > TINY) || nodes[id].brought > TINY);
  const minedBy = new Map(mining.items.map((m) => [m.id, m]));
  const mined = sources.flatMap((id) => minedBy.get(id) ?? []);
  const all = [...mined, ...steps];
  const done = all.filter((step) => isBuilt(state.built, step)).length;
  const total = all.length;

  const describeSources = () => {
    if (!sources.some((id) => state.bring[id])) return 'Mine';
    return sources.every((id) => state.bring[id] && !minedBy.has(id)) ? 'Import' : 'Mine and import';
  };
  return {
    doneText: `${done} of ${countOf(total, 'step')} built`,
    donePercent: total ? Math.round((done / total) * 100) : 0,
    buildAll: done < total ? () => planner.change({ built: withBuilt(state.built, all) }) : null,
    carry: buildCarryList(ctx, all),
    sourcesTitle: describeSources(),
    sources: sources.map((id) => {
      const machines = minedBy.get(id);
      return {
        ...label(id),
        rate: `${formatAmount(inputRate(solution, id))}/min`,
        was: wasText(ctx, formatAmount(inputRate(solution, id)), (b) => formatAmount(inputRate(b.solution, id))),
        what: machines ? stepText(state.built, machines, minedText(machines)) : originText(ctx, id),
        shortage: shortageText(ctx, id) || nodeShortageText(ctx, id),
        isBuilt: !!machines && isBuilt(state.built, machines),
        readers: readersOf(ctx, id),
        saidReaders: saidOf(readersOf(ctx, id)),
        toggle: machines ? () => toggleBuilt(ctx, machines) : null,
        open: () => selectPart(id),
      };
    }),
    steps: steps.map((step) => {
      const { id } = step;
      const made = nodes[id].made!;
      const shards = made.shards ? `, ${countOf(made.shards, 'shard')} each` : '';
      return {
        ...label(id),
        // On a wide screen the unit is above the column.
        rate: narrow || id === POWER ? rateText(id, nodes[id].rate) : formatAmount(nodes[id].rate),
        was: wasText(ctx, formatAmount(nodes[id].rate), (b) => formatAmount(madeRate(b.solution, id))),
        saidUnit: narrow || id === POWER ? '' : ` ${unitOf(id)}`,
        what: describeStep(ctx, step, changedMachinesText(ctx, id, pacedText(made)) + shards),
        isBuilt: isBuilt(state.built, step),
        isOpen: open === id,
        readers: readersOf(ctx, id),
        saidReaders: saidOf(readersOf(ctx, id)),
        toggle: () => toggleBuilt(ctx, step),
        open: () => selectPart(id),
        needs: Object.entries(nodes[id].ins).map(([k, rate]) => ({
          icon: itemIcon(k),
          label: `${formatAmount(rate)} ${itemName(k)}`,
          amount: formatAmount(rate),
          lanes: lanesText(ctx, k, rate),
        })),
      };
    }),
    unused: listUnused(ctx, all),
  };
}

const madeRate = ({ nodes }: Solution, id: ItemId) => (nodes[id]?.made ? nodes[id].rate : 0);
/** A step that a draft changes says from what, and how much of it stands already. */
const describeStep = ({ state, before }: ViewContext, step: Step, whole: string) => {
  const text = stepText(state.built, step, whole);
  if (!before || text === whole || !whole.includes('→') || state.built[step.id].recipe !== step.recipe) return text;
  const standing = remaining(state.built, step).counts[0];
  return `${whole}, ${standing} built`;
};

/** What the factory had before the draft, and no longer needs. */
function listUnused({ before }: ViewContext, steps: Step[]) {
  if (!before) return [];
  return stepsOf(before.solution, before.mining)
    .filter(({ id }) => !steps.some((s) => s.id === id))
    .map(({ id, machines }) => ({
      ...label(id),
      what: machines.map((m) => countOf(m.count, m.machine)).join(' and '),
    }));
}

/** When the nodes on the map give too little. */
const nodeShortageText = (ctx: ViewContext, id: ItemId) => {
  const lack = nodeLacks(ctx.nodeUse).find((l) => l.id === id);
  return lack ? `${formatAmount(lack.rate)} short` : '';
};

const addTo = (total: Rates, item: ItemId, amount: number) => {
  if (amount) total[item] = (total[item] ?? 0) + amount;
};

const partsFor = (jobs: { machines: Omit<Machines, 'shards'>[]; shards: number }[]) => {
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
function buildCarryList(ctx: ViewContext, steps: Step[]) {
  const { planner, state } = ctx;
  const left = steps
    .map((step) => remaining(state.built, step))
    .filter(({ machines, shards }) => machines.length || shards);
  const need = partsFor(left);
  // Ordered by what the whole plan takes, and finished parts stay listed, so ticking a step moves nothing.
  const whole = partsFor(steps.map((step) => ({ machines: step.machines, shards: shardsOf(step) })));
  const items = Object.keys(whole).sort((a, b) => whole[b] / STACK_SIZES[b] - whole[a] / STACK_SIZES[a]);
  const slots = items.reduce((sum, k) => sum + Math.ceil((need[k] ?? 0) / STACK_SIZES[k]), 0);

  return {
    isOpen: state.carryOpen,
    toggle: () => planner.setState({ carryOpen: !state.carryOpen }),
    summary: left.length ? `${formatAmount(slots)} ${nounFor(slots, 'slot')}` : 'Nothing left',
    items: items.map((k) => ({ ...label(k), amount: formatAmount(need[k] ?? 0), isDone: !need[k] })),
    note: left.length ? 'Without belts, pipes and power poles.' : '',
  };
}
