import { isBroughtIn, solve } from '../core/solver';
import { NODES } from '../data/world';
import { planMining, type Mining } from '../map/mining';
import { covers, nodeNeeds, nodeOutput } from '../map/siting';
import type { ItemId, Rates, Solution, Target } from '../types';
import { incomingOf, type PlanContent } from './content';

export interface NodeUse {
  /** Everything the plan takes from nodes. */
  needs: Target[];
  /** What the chosen nodes give. */
  output: Rates;
  /** What they give too little of. Without any node for it, a raw material is not decided yet. */
  lacks: Target[];
}

export function nodeUseOf(plan: PlanContent, solution: Solution): NodeUse {
  const { nodes, miner, minerSpeed } = plan;
  const needs = nodeNeeds(solution, incomingOf(plan));
  const output: Rates = {};
  nodes.forEach((i) => {
    const { item } = NODES[i];
    output[item] = (output[item] ?? 0) + nodeOutput(NODES[i], miner, minerSpeed);
  });
  const lacks = needs
    .filter(({ id, rate }) => output[id] && !covers(output[id], rate))
    .map(({ id, rate }) => ({ id, rate: rate - output[id] }));
  return { needs, output, lacks };
}

/** It is asked for every product at once, on every redraw of the picker. */
const known = new Map<ItemId, ItemId[]>();
/** The raw materials that a new plan for this product takes from nodes. */
export function nodeItemsOf(product: ItemId): ItemId[] {
  const items = known.get(product) ?? nodeNeeds(solve([{ id: product, rate: 1 }]), {}).map((n) => n.id);
  known.set(product, items);
  return items;
}

/** The miners and extractors that a plan takes. */
export function miningOf(plan: PlanContent, solution: Solution): Mining {
  const { water } = solution.nodes;
  return planMining({
    needs: nodeNeeds(solution, incomingOf(plan)),
    nodes: plan.nodes,
    miner: plan.miner,
    speed: plan.minerSpeed,
    water: water && !water.made && !isBroughtIn(incomingOf(plan), 'water') ? water.rate : 0,
  });
}
