import { isRaw, itemName } from '../core/catalog';
import { byName } from '../core/format';
import { TINY } from '../core/solver';
import { isFiltering, NO_FILTER, type Filter } from '../planner/filter';
import type { Planner } from '../planner/Planner';
import type { Factory, PlanNetwork } from '../planner/PlanNetwork';
import { NOTICEABLE } from '../plan/flows';
import type { ItemId, Target } from '../types';
import { label } from './context';

/** With fewer to choose from, all of them are in sight anyway. */
const SEARCH_FROM = 8;

/** A factory with how much it makes and uses of a part. */
export interface Found {
  factory: Factory;
  makes: Target[];
  uses: Target[];
}

/** What comes in from others or from nodes. */
function inputsOf(network: PlanNetwork, factory: Factory): ItemId[] {
  const { nodes, order } = network.solve(factory);
  return order.filter((id) => {
    const { goal, made, want, brought } = nodes[id];
    return !goal && (isRaw(id) && !made ? want : brought) > TINY;
  });
}

const outputsOf = (factory: Factory) => factory.targets.map((t) => t.id);

/** Those that match the text and both lists of parts. What a factory makes only for itself doesn't count. */
export function filterFactories(network: PlanNetwork, factories: Factory[], filter: Filter): Factory[] {
  const query = filter.text.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(query);
  const hasAny = (parts: ItemId[], wanted: ItemId[]) => !wanted.length || wanted.some((id) => parts.includes(id));
  return factories.filter((factory) => {
    const inputs = inputsOf(network, factory);
    const outputs = outputsOf(factory);
    return (
      hasAny(inputs, filter.inputs) &&
      hasAny(outputs, filter.outputs) &&
      (matches(factory.name) || [...outputs, ...inputs].some((id) => matches(itemName(id))))
    );
  });
}

/** "Motor", or "Motor +1". */
const partsText = ([first, ...more]: ItemId[]) =>
  first ? `${itemName(first)}${more.length ? ` +${more.length}` : ''}` : '';

export const filterText = ({ text, inputs, outputs }: Filter) =>
  [text.trim(), partsText(inputs), partsText(outputs)].filter(Boolean).join(', ');

/** The search and the menus above a list of factories. Null while there are only a few of them. */
export function buildFilter(planner: Planner, factories: Factory[], found: number) {
  const { network, state } = planner;
  const { filter } = state;
  const isOn = isFiltering(filter);
  if (factories.length < SEARCH_FROM && !isOn) return null;
  const change = (patch: Partial<Filter>) => planner.setState({ filter: { ...planner.state.filter, ...patch } });

  const menuOf = (name: string, key: 'inputs' | 'outputs', partsOf: (f: Factory) => ItemId[]) => {
    const picked = filter[key];
    return {
      name,
      value: partsText(picked),
      /** Only worked out once the menu is open. What is picked stays in it, even if no factory has it any more. */
      list: () =>
        [...new Set([...picked, ...factories.flatMap(partsOf)])]
          .map((id) => ({
            id,
            ...label(id),
            isOn: picked.includes(id),
            toggle: () => change({ [key]: picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id] }),
          }))
          .sort((a, b) => byName(a.name, b.name)),
    };
  };
  return {
    text: filter.text,
    type: (text: string) => change({ text }),
    menus: [menuOf('Inputs', 'inputs', (f) => inputsOf(network, f)), menuOf('Outputs', 'outputs', outputsOf)],
    result: isOn
      ? {
          text: found ? `${found} found` : 'Nothing found',
          clear: () => {
            planner.setState({ filter: NO_FILTER });
            planner.focus.rescue('.filter-button');
          },
        }
      : null,
  };
}
export type FilterView = NonNullable<ReturnType<typeof buildFilter>>;

/** The factories that make or use one part, also when it stays inside. */
export function findPart(network: PlanNetwork, factories: Factory[], id: ItemId): Found[] {
  const flows = network.flows();
  return factories.flatMap((factory) => {
    const { make, use, need } = flows.party(factory.id)!;
    const made = make[id] ?? 0;
    const used = Math.max(use[id] ?? 0, need[id] ?? 0);
    const makes = made > NOTICEABLE ? [{ id, rate: made }] : [];
    const uses = used > NOTICEABLE ? [{ id, rate: used }] : [];
    return makes.length || uses.length ? [{ factory, makes, uses }] : [];
  });
}
