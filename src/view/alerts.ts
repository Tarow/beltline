import { ALL_RECIPES, isRaw, itemIcon, itemName, lockedIn } from '../core/catalog';
import { ceilHundredths, formatAmount, joinNames } from '../core/format';
import { freeOutput } from '../map/siting';
import { NOTICEABLE } from '../game/flows';
import { nodeLacks } from './mining';
import type { ItemId, PlanNode } from '../types';
import { overLimit, type ViewContext } from './context';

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
  const { planner, state, solution, nodes, supplies, raws, limits, nodeUse, tab } = ctx;
  const { network } = planner;
  const openDetails = (id: string) => () => {
    planner.focus.enter();
    planner.openDetails(id);
  };
  const showMap = () => {
    planner.map.show();
    planner.focus.rescue('.page-name');
  };
  const alert = (id: string, amount: number, note: string, go: () => void): Alert => ({
    icon: itemIcon(id),
    text: `${itemName(id)}: ${formatAmount(amount)} short`,
    note,
    go,
  });

  const fromOthers = solution.order
    .filter((id) => supplies[id]?.short)
    .map((id) => {
      const { suppliers, name, short } = supplies[id];
      const isGone = suppliers.every((s) => !s.factory);
      return alert(
        id,
        short,
        isGone ? `its ${planner.state.game ? 'plan or factory' : 'plan'} is gone` : `from ${name}`,
        openDetails(id),
      );
    });
  // Parts other plans take from here, also ones this plan has stopped making.
  const flows = network.flows();
  const forOthers = flows.requested(state.planId).flatMap((id) => {
    const lack = flows.shortage(state.planId, id);
    if (lack <= NOTICEABLE) return [];
    const isMade = !!nodes[id];
    return {
      icon: itemIcon(id),
      text: `Other plans need ${formatAmount(lack)} more ${itemName(id)}`,
      note: isMade ? '' : `Make ${formatAmount(ceilHundredths(lack))} here`,
      go: isMade ? openDetails(id) : () => planner.supply.makeMore(id, lack),
    };
  });
  const overLimits = raws
    .filter((id) => overLimit(ctx, id))
    .map((id) => ({
      icon: itemIcon(id),
      text: `${itemName(id)}: ${formatAmount(overLimit(ctx, id))} more than you have`,
      note: `you have ${formatAmount(limits[id])} a minute`,
      go: () => planner.openDialog('limits'),
    }));
  const whyShort = state.site && !state.site.auto ? 'from the nodes you picked' : 'not enough free nodes';
  // Without a place, a plan can still ask for more than the map has left.
  const lacks =
    state.site || !state.game || state.shared
      ? nodeLacks(nodeUse)
      : nodeUse.needs.flatMap(({ id, rate }) => {
          const free = freeOutput(id, nodeUse.claims, state.miner, state.minerSpeed);
          return rate - free > NOTICEABLE ? [{ id, rate: rate - free }] : [];
        });
  // The map tab shows these itself.
  const fromNodes = (tab === 'map' ? [] : lacks)
    .filter(({ id }) => !overLimit(ctx, id))
    .map(({ id, rate }) => alert(id, rate, whyShort, showMap));
  const inLoop = solution.loops && solution.order.find((id) => isInLoop(id, nodes));
  const loops = inLoop
    ? [
        {
          icon: itemIcon(inLoop),
          text: 'Some recipes feed each other',
          note: `so the amounts are wrong. ${itemName(inLoop)} is one of them`,
          go: openDetails(inLoop),
        },
      ]
    : [];
  const hintFor = (id: ItemId) => {
    // Only what is made straight from raw materials, because the rest comes much later in the game.
    const other = ALL_RECIPES.find((r) => !r.alt && r.by[id] && Object.keys(r.ins).every(isRaw));
    return other ? `Making ${itemName(other.item)} gives some too` : 'an alternate recipe';
  };
  const locked = lockedIn(solution, state.owned);
  const names = locked.map((id) => nodes[id].made!.recipe.name);
  const toUnlock = locked.slice(0, 1).map((id) => ({
    icon: itemIcon(id),
    text: names.length > 1 ? `${names.length} recipes aren't unlocked` : `The recipe ${names[0]} isn't unlocked`,
    note: names.length > 1 ? joinNames(names) : hintFor(id),
    go: openDetails(id),
  }));
  return [...loops, ...fromOthers, ...forOthers, ...overLimits, ...fromNodes, ...toUnlock];
}
