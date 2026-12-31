import { DEFAULT_RECIPE, isFluid, isRaw, RECIPE_BY_NAME } from '../core/catalog';
import { FUEL_ENERGY, FUEL_WASTE, GENERATORS } from '../data/generators';
import { NODES } from '../data/world';
import { nodeOutput, WATER_EXTRACTOR_RATE } from '../map/siting';
import type { ItemId, MinerTier, Rates } from '../types';
import type { MinerGroup, Running } from './types';

/** Clocks are rounded, so a tiny bit left over is no product. */
const NOTICEABLE_SURPLUS = 0.05;

export const addRates = (total: Rates, rates: Rates, factor = 1) => {
  Object.entries(rates).forEach(([id, rate]) => (total[id] = (total[id] ?? 0) + rate * factor));
  return total;
};

export const minerTier = (machine: string) => (Number(/Mk\.([123])$/.exec(machine)?.[1]) || 1) as MinerTier;
export const canBeMined = (item: ItemId, machine: string) =>
  item === 'water' ? /^(Water|Resource Well)/.test(machine) : isFluid(item) !== /^Miner/.test(machine);

/** What miners or extractors give a minute. Without a known node, they count as standing on normal ones. */
export function minedBy({ item, machine, count, clock, node }: MinerGroup): number {
  if (machine === 'Water Extractor') return count * WATER_EXTRACTOR_RATE * clock;
  // A pressurizer only drives the extractors around it.
  if (machine === 'Resource Well Pressurizer') return 0;
  const normal = { item, purity: 1 as const, well: machine === 'Resource Well Extractor' };
  return count * nodeOutput(node === undefined ? normal : NODES[node], minerTier(machine), clock);
}

/** What a factory makes and uses a minute when everything that stands runs at its set speed. */
export function runningRates({ groups, mining, generators }: Running): { make: Rates; use: Rates } {
  const make: Rates = {};
  const use: Rates = {};
  groups.forEach(({ recipe, count, clock, boost = 1 }) => {
    const { item, out, by, ins } = RECIPE_BY_NAME[recipe];
    const speed = count * clock;
    addRates(make, { [item]: out }, speed * boost);
    addRates(make, by, speed * boost);
    addRates(use, ins, speed);
  });
  mining.forEach((group) => addRates(make, { [group.item]: minedBy(group) }));
  generators.forEach(({ fuel, count, clock, machine }) => {
    const speed = count * clock;
    const { power, water } = GENERATORS[machine];
    if (water) addRates(use, { water }, speed);
    if (!fuel) return;
    // One MW is 60 MJ a minute.
    const burnt = (power * 60) / FUEL_ENERGY[fuel];
    addRates(use, { [fuel]: burnt }, speed);
    const waste = FUEL_WASTE[fuel];
    if (waste) addRates(make, { [waste[0]]: burnt * waste[1] }, speed);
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
/** What leaves it. The most advanced part comes first, because that says best which factory it is. */
export const productsOf = (running: Running): ItemId[] => {
  const { make, use } = runningRates(running);
  const net = (id: ItemId) => make[id] - (use[id] ?? 0);
  const all = Object.keys(make).filter((id) => net(id) > NOTICEABLE_SURPLUS);
  // What is only dug up and not used up doesn't count next to what is made.
  const made = all.filter((id) => !isRaw(id));
  return (made.length ? made : all).sort((a, b) => stepsTo(b) - stepsTo(a) || net(b) - net(a));
};

/** Water extractors and oil extractors are no miners. */
export const countMachines = ({ groups, mining, generators }: Running) => {
  const sum = (list: { count: number }[]) => list.reduce((total, g) => total + g.count, 0);
  const isMiner = ({ machine }: MinerGroup) => machine.startsWith('Miner');
  return {
    machines: sum(groups),
    miners: sum(mining.filter(isMiner)),
    extractors: sum(mining.filter((m) => !isMiner(m))),
    generators: sum(generators),
  };
};
/** MW that its generators give at most. */
export const generatedPower = ({ generators }: Running) =>
  generators.reduce((sum, g) => sum + g.count * g.clock * GENERATORS[g.machine].power, 0);

/** The part of the time that its machines were busy, from 0 to 1. Null if nobody measured it. */
export function uptimeOf({ groups, mining, generators }: Running): number | null {
  const measured = [...groups, ...mining, ...generators].filter((g) => g.uptime !== undefined);
  const count = measured.reduce((sum, g) => sum + g.count, 0);
  return count ? measured.reduce((sum, g) => sum + g.count * g.uptime!, 0) / count : null;
}

/** Which nodes have a miner or an extractor on them. */
export const nodesInUse = ({ mining }: Running) => mining.flatMap(({ node }) => (node === undefined ? [] : [node]));
