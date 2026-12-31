import { isFluid } from '../core/catalog';
import { MINING_POWER } from '../data/buildCosts';
import { NODES, type ResourceNode } from '../data/world';
import { POWER_EXPONENT, shardsFor, TINY } from '../core/solver';
import type { ItemId, MinerTier, Target } from '../types';
import { nodeOutput, WATER_EXTRACTOR_RATE } from './siting';
import { distance } from './terrain';

/** Machines of one kind. */
export interface Machines {
  machine: string;
  count: number;
  /** Power shards in each. */
  shards: number;
}
export interface MinedItem {
  id: ItemId;
  machines: Machines[];
  /** How fast they have to run. */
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
const WELL_EXTRACTOR = 'Resource Well Extractor';
const OPEN_NODE_ITEMS = new Set(NODES.filter((n) => !n.well).map((n) => n.item));

export const isMiner = (machine: string) => machine.startsWith('Miner');

const countWells = (nodes: ResourceNode[]) =>
  nodes.filter((n, i) => !nodes.slice(0, i).some((p) => distance(p, n) < WELL_SIZE)).length;

interface MiningOptions {
  needs: Target[];
  /** The nodes that feed the factory. */
  nodes: number[];
  miner: MinerTier;
  speed: number;
  /** Water a minute. It comes from any shore, so it needs no node. */
  water: number;
}

/** The miners and extractors a plan needs, and the power they take. */
export function planMining({ needs, nodes, miner, speed, water }: MiningOptions): Mining {
  const mined = needs.map(({ id, rate }): MinedItem => {
    const mine = nodes.map((i) => NODES[i]).filter((n) => n.item === id);
    const isEstimate = !mine.length;
    const isWell = !OPEN_NODE_ITEMS.has(id);
    const normal = nodeOutput({ item: id, purity: 1, well: isWell }, miner);
    const guess = Math.max(1, Math.ceil(rate / (normal * speed) - 1e-6));
    const most = isEstimate ? guess * normal : mine.reduce((sum, n) => sum + nodeOutput(n, miner), 0);
    const clock = Math.min(speed, rate / most);
    const shards = shardsFor(clock);
    const inWells = mine.filter((n) => n.well);
    const [open, wells, extractors] = !isEstimate
      ? [mine.length - inWells.length, countWells(inWells), inWells.length]
      : isWell
        ? [0, Math.ceil(guess / WELL_NODES), guess]
        : [guess, 0, 0];
    const machines: Machines[] = [
      { machine: isFluid(id) ? 'Oil Extractor' : `Miner Mk.${miner}`, count: open, shards },
      // The pressurizer sets the speed for the whole well, so only that takes shards.
      { machine: PRESSURIZER, count: wells, shards },
      { machine: WELL_EXTRACTOR, count: extractors, shards: 0 },
    ].filter((m) => m.count);
    return { id, machines, clock, power: powerOf(machines, clock), isEstimate };
  });
  if (water > TINY) {
    const count = Math.max(1, Math.ceil(water / WATER_EXTRACTOR_RATE - 1e-9));
    const clock = water / (count * WATER_EXTRACTOR_RATE);
    const machines = [{ machine: 'Water Extractor', count, shards: 0 }];
    mined.push({ id: 'water', machines, clock, power: powerOf(machines, clock), isEstimate: false });
  }
  return { items: mined, power: mined.reduce((sum, m) => sum + (m.isEstimate ? 0 : m.power), 0) };
}

const powerOf = (machines: Machines[], clock: number) =>
  machines.reduce((sum, m) => sum + m.count * MINING_POWER[m.machine], 0) * Math.pow(clock, POWER_EXPONENT);
