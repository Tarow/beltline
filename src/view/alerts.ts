import { itemIcon, itemName } from '../core/catalog';
import { ceilHundredths, formatAmount } from '../core/format';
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
  const others = 'for your other plans';
  const openDetails = (id: string) => () => {
    planner.focus.enter();
    planner.openDetails(id);
  };
  const showMap = () => {
    planner.map.show();
    planner.focus.rescue('.page-name');
  };
  const alert = (id: string, amount: number, lacks: 'short' | 'too few', note: string, go: () => void): Alert => ({
    icon: itemIcon(id),
    text: `${itemName(id)}: ${formatAmount(amount)} ${lacks}`,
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
        'short',
        isGone ? `its ${planner.state.game ? 'plan or factory' : 'plan'} is gone` : `from ${name}`,
        openDetails(id),
      );
    });
  // Parts other plans take from here, also ones this plan has stopped making.
  const here = state.shared ? undefined : network.find(state.planId);
  const forOthers = (here ? network.requested(here.id) : []).flatMap((id) => {
    const lack = network.shortage(here!, id);
    if (lack <= NOTICEABLE) return [];
    if (nodes[id]) return alert(id, lack, 'too few', others, openDetails(id));
    const note = `${others}. Make ${formatAmount(ceilHundredths(lack))} here`;
    return alert(id, lack, 'too few', note, () => planner.supply.makeMore(id, lack));
  });
  const overLimits = raws
    .filter((id) => overLimit(ctx, id))
    .map((id) => {
      const note = `you have ${formatAmount(limits[id])} a minute`;
      return alert(id, overLimit(ctx, id), 'short', note, () => planner.openDialog('limits'));
    });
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
    .map(({ id, rate }) => alert(id, rate, 'short', whyShort, showMap));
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
  return [...loops, ...fromOthers, ...forOthers, ...overLimits, ...fromNodes];
}
