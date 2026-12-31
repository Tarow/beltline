import { POWER } from '../core/catalog';
import { addRates } from '../core/rates';
import { NOTICEABLE } from '../plan/flows';
import { nodeUseOf } from '../plan/nodeUse';
import type { Factory, PlanNetwork } from '../planner/PlanNetwork';
import type { Rates, Target } from '../types';
import { nodeLacks } from './mining';

/** What a factory doesn't get enough of, from others or from its nodes. */
export function lacksOf(network: PlanNetwork, { id, plan, targets }: Factory): Target[] {
  const imports = Object.keys(plan.bring)
    .map((item) => ({ id: item, rate: network.supply(item, id)?.short ?? 0 }))
    .filter((l) => l.rate);
  return [...imports, ...nodeLacks(nodeUseOf(plan, network.solve({ targets, plan })))];
}

/**
 * What all factories together make, lack and have left. A part can be short and free at once, because what is left in
 * one place only helps elsewhere once it is sent there.
 */
export function balanceOf(network: PlanNetwork, factories: Factory[]) {
  const flows = network.flows();
  const made: Rates = {};
  const short: Rates = {};
  const free: Rates = {};
  factories.forEach((factory) => {
    lacksOf(network, factory).forEach(({ id, rate }) => addRates(short, { [id]: rate }));
    Object.entries(flows.party(factory.id)?.make ?? {}).forEach(([item, rate]) => {
      if (item === POWER || rate <= NOTICEABLE) return;
      addRates(made, { [item]: rate });
      addRates(free, { [item]: flows.free(factory.id, item) });
    });
  });
  return { made, short, free };
}
