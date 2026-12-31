import type { ItemId } from '../types';
import { NOTICEABLE, type Flows, type Party } from './flows';

/** One factory's share in a part. */
export interface PartShare {
  id: string;
  /** Made a minute, before its own machines take theirs. */
  made: number;
  free: number;
  /** What it needs from outside. */
  need: number;
  /** What is missing of that. */
  short: number;
}
/** A part across all factories. */
export interface PartTotal {
  item: ItemId;
  made: number;
  /** By all machines, whether they get it or not. */
  used: number;
  free: number;
  /** Missing at factories that count on another one for it. */
  short: number;
  shares: PartShare[];
}

/** Adds up every part that these factories make or need. */
export function addUpParts(flows: Flows, parties: Party[]): PartTotal[] {
  const totals = new Map<ItemId, PartTotal>();
  parties.forEach((party) => {
    const { id, make, use, need, sources } = party;
    const items = new Set([make, use, need, sources].flatMap((record) => Object.keys(record)));
    items.forEach((item) => {
      const total = totals.get(item) ?? { item, made: 0, used: 0, free: 0, short: 0, shares: [] };
      const wanted = need[item] ?? 0;
      const share = {
        id,
        made: make[item] ?? 0,
        free: flows.free(id, item),
        need: wanted,
        short: sources[item]?.length ? flows.supply(id, item).short : 0,
      };
      total.made += share.made;
      total.used += use[item] ?? 0;
      total.free += share.free;
      total.short += share.short;
      if (share.made > NOTICEABLE || wanted > NOTICEABLE || share.short) total.shares.push(share);
      totals.set(item, total);
    });
  });
  return [...totals.values()].filter((t) => t.made > NOTICEABLE || t.used > NOTICEABLE || t.short > NOTICEABLE);
}
