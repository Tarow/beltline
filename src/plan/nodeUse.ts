import { isBroughtIn } from '../core/solver';
import { NODES } from '../data/world';
import { planMining, type Mining } from '../map/mining';
import { covers, nodeNeeds, nodeOutput } from '../map/siting';
import type { Rates, Solution, Target } from '../types';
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
