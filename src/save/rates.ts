import { DEFAULT_RECIPE, isFluid, isRaw, RECIPE_BY_NAME } from '../core/catalog';
import { addRates } from '../core/rates';
import { NODES } from '../data/world';
import { nodeOutput, WATER_EXTRACTOR_RATE } from '../map/siting';
import { isProduct } from '../plan/content';
import type { ItemId, MinerTier, Rates } from '../types';
import type { SavedBuilding } from './types';

/** Clocks are rounded, so a tiny bit left over is no product. */
export const NOTICEABLE_SURPLUS = 0.05;

export const minerTier = (machine: string) => (Number(/Mk\.([123])$/.exec(machine)?.[1]) || 1) as MinerTier;
export const canBeMined = (item: ItemId, machine: string) =>
  item === 'water' ? /^(Water|Resource Well)/.test(machine) : isFluid(item) !== /^Miner/.test(machine);

/** What a miner or extractor gives a minute. Without a known node, it counts as standing on a normal one. */
function minedBy({ item, machine, clock, node }: SavedBuilding): number {
  if (machine === 'Water Extractor') return WATER_EXTRACTOR_RATE * clock;
  // A pressurizer only drives the extractors around it.
  if (machine === 'Resource Well Pressurizer') return 0;
  const normal = { item: item!, purity: 1 as const, well: machine === 'Resource Well Extractor' };
  return nodeOutput(node === undefined ? normal : NODES[node], minerTier(machine), clock);
}

/** What these buildings make and use a minute when all of them run at their set speed. */
export function ratesOf(buildings: SavedBuilding[]): { make: Rates; use: Rates } {
  const make: Rates = {};
  const use: Rates = {};
  buildings.forEach((building) => {
    const { kind, clock, recipe, item, boost = 1 } = building;
    if (kind === 'miner') addRates(make, { [item!]: minedBy(building) });
    else {
      const made = RECIPE_BY_NAME[recipe!];
      addRates(make, { [made.item]: made.out }, clock * boost);
      addRates(make, made.by, clock * boost);
      addRates(use, made.ins, clock);
    }
  });
  return { make, use };
}

/** How many steps it takes to make something from raw materials. */
const stepsTo = (() => {
  const known: Record<ItemId, number> = {};
  const count = (id: ItemId): number => {
    if (known[id] !== undefined) return known[id];
    known[id] = 0;
    const inputs = isRaw(id) ? [] : Object.keys(DEFAULT_RECIPE[id]?.ins ?? {});
    return (known[id] = inputs.length ? 1 + Math.max(...inputs.map(count)) : 0);
  };
  return count;
})();
/** What leaves these buildings. The most advanced part comes first, because that says best which factory it is. */
export const productsOf = (buildings: SavedBuilding[]): ItemId[] => {
  const { make, use } = ratesOf(buildings);
  const net = (id: ItemId) => make[id] - (use[id] ?? 0);
  const all = Object.keys(make).filter((id) => isProduct(id) && net(id) > NOTICEABLE_SURPLUS);
  // What is only dug up and not used up doesn't count next to what is made.
  const made = all.filter((id) => !isRaw(id));
  return (made.length ? made : all).sort((a, b) => stepsTo(b) - stepsTo(a) || net(b) - net(a));
};
