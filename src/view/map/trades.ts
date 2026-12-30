import { TINY } from '../../core/solver';
import type { ItemId } from '../../types';
import type { Factory } from '../../planner/PlanNetwork';
import type { ViewContext } from '../context';

/** A part that one factory brings in from another and still needs. */
export interface Link {
  item: ItemId;
  from: Factory;
  to: Factory;
  rate: number;
}
/** The same, as the factory on screen sees it. */
export interface Trade {
  item: ItemId;
  other: Factory;
  isIncoming: boolean;
  rate: number;
}

/** Everything that travels between these factories. */
export function findLinks({ planner }: ViewContext, factories: Factory[]): Link[] {
  const byId = new Map(factories.map((f) => [f.id, f]));
  return planner.network
    .flows()
    .all()
    .flatMap(({ item, from, to, rate }) => {
      const [giver, taker] = [byId.get(from), byId.get(to)];
      return giver && taker && rate > TINY ? [{ item, from: giver, to: taker, rate }] : [];
    });
}

export const tradesOf = (links: Link[], id: string): Trade[] =>
  links
    .filter((l) => l.from.id === id || l.to.id === id)
    .map(({ item, from, to, rate }) => ({ item, rate, isIncoming: to.id === id, other: to.id === id ? from : to }));
