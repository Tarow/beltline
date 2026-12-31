import { TINY } from '../../core/solver';
import type { ItemId } from '../../types';
import type { Factory } from '../../planner/PlanNetwork';
import type { ViewContext } from '../context';

/** A part that one factory imports from another and still needs. */
export interface Link {
  item: ItemId;
  from: Factory;
  to: Factory;
  rate: number;
  /** How much of that isn't there. */
  short: number;
}
/** The same, as the selected factory sees it. */
export interface Trade {
  item: ItemId;
  other: Factory;
  rate: number;
  short: number;
  isIncoming: boolean;
}

/** Everything that travels between these factories. */
export function findLinks({ planner }: ViewContext, factories: Factory[]): Link[] {
  const byId = new Map(factories.map((f) => [f.id, f]));
  const flows = planner.network.flows();
  return flows.all().flatMap(({ item, from, to, rate }) => {
    const [giver, taker] = [byId.get(from), byId.get(to)];
    if (!giver || !taker || rate <= TINY) return [];
    const { short = 0 } = flows.supply(to, item).sources.find((s) => s.from === from) ?? {};
    return [{ item, from: giver, to: taker, rate, short }];
  });
}

export const tradesOf = (links: Link[], id: string): Trade[] =>
  links
    .filter((l) => l.from.id === id || l.to.id === id)
    .map(({ item, from, to, rate, short }) => {
      const isIncoming = to.id === id;
      return { item, rate, short, isIncoming, other: isIncoming ? from : to };
    });
