import { itemIcon, itemName, lockedIn } from '../core/catalog';
import { formatAmount, joinNames } from '../core/format';
import { NOTICEABLE } from '../plan/flows';
import { nodeLacks } from './mining';
import type { ItemId, PlanNode } from '../types';
import { overLimit, type ViewContext } from './context';
import { visitFactory } from './suppliers';

export interface Alert {
  icon: string;
  text: string;
  note: string;
  go: () => void;
}

/** Whether making a part takes the part itself, some steps earlier. */
function isInLoop(id: ItemId, nodes: Record<ItemId, PlanNode>) {
  const seen = new Set<ItemId>();
  const queue = [id];
  while (queue.length) {
    const inputs = Object.keys(nodes[queue.pop()!]?.made?.recipe.ins ?? {});
    if (inputs.includes(id)) return true;
    inputs.filter((i) => !seen.has(i)).forEach((i) => queue.push(i) && seen.add(i));
  }
  return false;
}

/** What keeps the plan from working: recipes that go round in circles, and everything it has too little of, with a way to where it can be solved. */
export function buildAlerts(ctx: ViewContext): Alert[] {
  const { planner, state, solution, nodes, supplies, limited, limits, nodeUse } = ctx;
  const { network } = planner;
  const openDetails = (id: string) => () => {
    planner.focus.enter();
    planner.openDetails(id);
  };
  const showMap = () => void planner.map.openFactory(state.planId);
  const alert = (id: string, amount: number, note: string, go: () => void): Alert => ({
    icon: itemIcon(id),
    text: `${itemName(id)}: ${formatAmount(amount)} short`,
    note,
    go,
  });

  const fromOthers = solution.order
    .filter((id) => supplies[id]?.short)
    .map((id) => {
      const { name, short } = supplies[id];
      return alert(id, short, `from ${name}`, openDetails(id));
    });
  // Parts that factories take from here, also ones this plan has stopped making.
  const flows = network.flows();
  const forOthers = flows.requested(state.planId).flatMap((id) => {
    const lack = flows.shortage(state.planId, id);
    if (lack <= NOTICEABLE) return [];
    const [{ factory: taker }, ...more] = network.takers(id, state.planId);
    const isMade = !!nodes[id];
    return {
      icon: itemIcon(id),
      text: `${itemName(id)}: ${formatAmount(lack)} short for others`,
      note: isMade ? '' : `to ${taker.name}${more.length ? ` and ${more.length} more` : ''}`,
      go: isMade ? openDetails(id) : () => visitFactory(planner, taker.id, id),
    };
  });
  const overLimits = limited
    .filter((id) => overLimit(ctx, id) && !supplies[id]?.short)
    .map((id) =>
      alert(id, overLimit(ctx, id), `you have ${formatAmount(limits[id])}/min`, () => planner.openDialog('limits')),
    );
  const fromNodes = nodeLacks(nodeUse)
    .filter(({ id }) => !overLimit(ctx, id))
    .map(({ id, rate }) => alert(id, rate, 'from the nodes you picked', showMap));
  const inLoop = solution.loops && solution.order.find((id) => isInLoop(id, nodes));
  const loops = inLoop
    ? [
        {
          icon: itemIcon(inLoop),
          text: 'Recipe loop: amounts are wrong',
          note: `includes ${itemName(inLoop)}`,
          go: openDetails(inLoop),
        },
      ]
    : [];
  const locked = lockedIn(solution, state.owned);
  const names = locked.map((id) => nodes[id].made!.recipe.name);
  const toUnlock = locked.slice(0, 1).map((id) => ({
    icon: itemIcon(id),
    text: names.length > 1 ? `${names.length} recipes aren't unlocked` : `${names[0]} isn't unlocked`,
    note: names.length > 1 ? joinNames(names) : '',
    go: openDetails(id),
  }));
  return [...loops, ...fromOthers, ...forOthers, ...overLimits, ...fromNodes, ...toUnlock];
}
