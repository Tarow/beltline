import { isFluid } from '../core/catalog';
import { MINING_POWER } from '../data/buildCosts';
import { NODES, type ResourceNode } from '../data/world';
import { MAX_CLOCK, POWER_EXPONENT, shardsFor, TINY } from '../core/solver';
import type { ItemId, MinerTier, Point, Rates, Target } from '../types';
import { nodeOutput, WATER_EXTRACTOR_RATE } from './siting';
import { distance } from './terrain';

/** Machines of one kind that get a raw material out of the ground. */
export interface MiningMachines {
  machine: string;
  count: number;
  /** Power shards in each. */
  shards: number;
}
export interface MinedItem {
  id: ItemId;
  /** What the plan needs of it a minute. */
  rate: number;
  machines: MiningMachines[];
  /** How fast they have to run. They never run faster than the plan needs. */
  clock: number;
  power: number;
  /** Without nodes to go by, all of them are taken to be normal ones. */
  isEstimate: boolean;
}
export interface Mining {
  items: MinedItem[];
  /** Without what is only an estimate. */
  power: number;
}

/** Nodes of one resource well are closer together than this, and wells are much further apart. */
const WELL_SIZE = 200;
/** Every resource well has at least this many nodes. */
const WELL_NODES = 6;
const PRESSURIZER = 'Resource Well Pressurizer';
const WELL_ITEMS = new Set(NODES.filter((n) => n.well).map((n) => n.item));
const OPEN_NODE_ITEMS = new Set(NODES.filter((n) => !n.well).map((n) => n.item));

const countWells = (nodes: ResourceNode[]) => {
  const wells: Point[][] = [];
  nodes.forEach((n) => {
    const well = wells.find((w) => w.some((p) => distance(p, n) < WELL_SIZE));
    if (well) well.push(n);
    else wells.push([n]);
  });
  return wells.length;
};

interface MiningOptions {
  needs: Target[];
  /** The nodes that feed the factory, without those another plan uses. */
  nodes: number[];
  /** What these give at the chosen speed. */
  output: Rates;
  miner: MinerTier;
  speed: number;
  /** Water a minute. It comes from any shore, so it needs no node. */
  water: number;
}

/** The miners and extractors a plan needs, and the power they take. */
export function planMining({ needs, nodes, output, miner, speed, water }: MiningOptions): Mining {
  const mined = needs.map(({ id, rate }): MinedItem => {
    const mine = nodes.map((i) => NODES[i]).filter((n) => n.item === id);
    const isEstimate = !mine.length;
    const isWell = !OPEN_NODE_ITEMS.has(id) && WELL_ITEMS.has(id);
    const normal = nodeOutput({ item: id, purity: 1, well: isWell }, miner, speed);
    const guess = Math.max(1, Math.ceil(rate / normal - 1e-6));
    const inWells = mine.filter((n) => n.well);
    const atWells = isEstimate ? (isWell ? guess : 0) : inWells.length;
    const atNodes = isEstimate ? (isWell ? 0 : guess) : mine.length - inWells.length;
    const wells = isEstimate ? Math.ceil(atWells / WELL_NODES) : countWells(inWells);

    const clock = speed * Math.min(1, rate / (isEstimate ? guess * normal : output[id]));
    const shards = shardsFor(clock);
    const machines = [
      { machine: isFluid(id) ? 'Oil Extractor' : `Miner Mk.${miner}`, count: atNodes, shards },
      // The pressurizer sets the speed for the whole well, so only that takes shards.
      { machine: PRESSURIZER, count: wells, shards },
      { machine: 'Resource Well Extractor', count: atWells, shards: 0 },
    ].filter((m) => m.count);
    return { id, rate, machines, clock, power: powerOf(machines, clock), isEstimate };
  });
  if (water > TINY) {
    const count = Math.max(1, Math.ceil(water / WATER_EXTRACTOR_RATE - 1e-9));
    const clock = water / (count * WATER_EXTRACTOR_RATE);
    const machines = [{ machine: 'Water Extractor', count, shards: 0 }];
    mined.push({ id: 'water', rate: water, machines, clock, power: powerOf(machines, clock), isEstimate: false });
  }
  return { items: mined, power: mined.reduce((sum, m) => sum + (m.isEstimate ? 0 : m.power), 0) };
}

const powerOf = (machines: MiningMachines[], clock: number) =>
  machines.reduce((sum, m) => sum + m.count * MINING_POWER[m.machine], 0) *
  Math.pow(Math.min(clock, MAX_CLOCK), POWER_EXPONENT);
