import { itemIcon, itemName, POWER } from '../core/catalog';
import { countOf, formatAmount, nounFor } from '../core/format';
import { isBroughtIn, TINY } from '../core/solver';
import type { ItemId, Rates } from '../types';
import { BUILD_COSTS, STACK_SIZES } from '../data/buildCosts';
import type { Machines } from '../map/mining';
import type { PlannerState } from '../planner/state';
import { label, lanesText, originText, pacedText, rateText, shortageText, unitOf, type ViewContext } from './context';
import { minedText, nodeLacks } from './mining';
import { readersOf, saidOf } from './people';
import { isBuilt, remaining, shardsOf, stepOf, withBuilt, type Step } from '../plan/progress';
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

  /** Raw materials can be dug up here and come in as well. */
  const extra = (id: ItemId) => (isBroughtIn(ctx.imports, id) ? 0 : nodes[id].brought);
  const describeSources = () => {
    if (!sources.some((id) => state.bring[id])) return 'Mine';
    return sources.every((id) => state.bring[id] && !minedBy.has(id)) ? 'Import' : 'Mine and import';
  };
  return {
    doneText: `${done} of ${total} built`,
    donePercent: total ? Math.round((done / total) * 100) : 0,
    buildAll: done < total ? () => planner.change({ built: withBuilt(state.built, all) }) : null,
    carry: buildCarryList(ctx, all),
    sourcesTitle: describeSources(),
    sources: sources.map((id) => {
      const machines = minedBy.get(id);
      return {
        ...label(id),
        rate: `${formatAmount(nodes[id].made ? nodes[id].brought : nodes[id].rate + extra(id))}/min`,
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
        saidUnit: narrow || id === POWER ? '' : ` ${unitOf(id)}`,
        what: stepText(state.built, step, pacedText(made) + shards),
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
  };
}

/** What to do when the nodes on the map give too little. */
const nodeShortageText = (ctx: ViewContext, id: ItemId) => {
  const lack = nodeLacks(ctx.nodeUse).find((l) => l.id === id);
  return lack ? `${formatAmount(lack.rate)} short, select more nodes` : '';
};

const addTo = (total: Rates, item: ItemId, amount: number) => {
  if (amount) total[item] = (total[item] ?? 0) + amount;
};

const purposeOf = ({ id }: Step, left: Omit<Machines, 'shards'>[]) => {
  if (left.length) return `For ${left.map((m) => countOf(m.count, m.machine)).join(' and ')} (${itemName(id)}).`;
  return `Power shards for ${itemName(id)}.`;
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
  const onlyNext = state.carryView === 'next';
  const left = steps
    .map((step) => ({ step, ...remaining(state.built, step) }))
    .filter(({ machines, shards }) => machines.length || shards);
  const need = partsFor(onlyNext ? left.slice(0, 1) : left);
  // Ordered by what the whole plan takes, and finished parts stay listed, so ticking a step moves nothing.
  const whole = partsFor(steps.map((step) => ({ machines: step.machines, shards: shardsOf(step) })));
  const items = Object.keys(whole)
    .filter((k) => !onlyNext || need[k])
    .sort((a, b) => whole[b] / STACK_SIZES[b] - whole[a] / STACK_SIZES[a]);
  const slots = items.reduce((sum, k) => sum + Math.ceil((need[k] ?? 0) / STACK_SIZES[k]), 0);

  const explain = () => {
    if (!left.length) return '';
    const extra = 'Without belts, pipes and power poles.';
    return onlyNext ? `${purposeOf(left[0].step, left[0].machines)} ${extra}` : extra;
  };
  const choice = (view: PlannerState['carryView'], name: string) => ({
    name,
    isOn: state.carryView === view,
    pick: () => planner.setState({ carryView: view }),
  });
  return {
    isOpen: state.carryOpen,
    toggle: () => planner.setState({ carryOpen: !state.carryOpen }),
    summary: left.length ? `${formatAmount(slots)} ${nounFor(slots, 'slot')}` : 'Nothing left',
    choices: [choice('all', 'All'), choice('next', 'Next step')],
    isShort: onlyNext,
    items: items.map((k) => ({ ...label(k), amount: formatAmount(need[k] ?? 0), isDone: !need[k] })),
    note: explain(),
  };
}
