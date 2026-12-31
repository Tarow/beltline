import { isRaw, itemName } from '../core/catalog';
import { TINY } from '../core/solver';
import type { Factory, PlanNetwork } from '../planner/PlanNetwork';
import type { Target } from '../types';

/** With fewer to choose from, all of them are in sight anyway. */
export const SEARCH_FROM = 8;

/** A factory that matches a search, with the parts that do. Without any, only its name does. */
export interface Found {
  factory: Factory;
  makes: Target[];
  uses: Target[];
}

/** What comes in from others or from nodes. */
function inputsOf(network: PlanNetwork, factory: Factory): Target[] {
  const { nodes, order } = network.solve(factory);
  return order.flatMap((id) => {
    const { goal, made, want, brought } = nodes[id];
    const rate = isRaw(id) && !made ? want : brought;
    return !goal && rate > TINY ? [{ id, rate }] : [];
  });
}

/** Looks for a text in names, products and inputs. */
export function searchFactories(network: PlanNetwork, factories: Factory[], text: string): Found[] {
  const query = text.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(query);
  return factories.flatMap((factory) => {
    const makes = factory.targets.filter((t) => matches(itemName(t.id)));
    const uses = inputsOf(network, factory).filter((t) => matches(itemName(t.id)));
    return makes.length || uses.length || matches(factory.name) ? [{ factory, makes, uses }] : [];
  });
}
