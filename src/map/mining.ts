import { isFluid } from '../core/catalog';
import { MINING_POWER } from '../data/buildCosts';
import { NODES, type ResourceNode } from '../data/world';
import { MAX_CLOCK, POWER_EXPONENT, shardsFor, TINY } from '../core/solver';
import type { ItemId, MinerTier, Rates, Target } from '../types';
import { minerAt, nodeOutput, type NodeClaims, WATER_EXTRACTOR_RATE } from './siting';
import { distance } from './terrain';

/** Machines of one kind. */
export interface Machines {
  machine: string;
  count: number;
  /** Power shards in each. */
  shards: number;
  /** Where miners and extractors stand, if that is known. A pressurizer has one node of its well. */
  nodes?: number[];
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
/** Whether what stands on one node does for the other one as well. */
export const isSamePlace = (machine: string, a: number, b: number) =>
  a === b || (machine === PRESSURIZER && distance(NODES[a], NODES[b]) < WELL_SIZE);

/** One node of each well. */
const wellsOf = (nodes: ResourceNode[]) =>
  nodes.filter((n, i) => !nodes.slice(0, i).some((p) => isSamePlace(PRESSURIZER, p.index, n.index)));

const sumOf = (nodes: ResourceNode[], amount: (n: ResourceNode) => number) =>
  nodes.reduce((sum, n) => sum + amount(n), 0);

interface MiningOptions {
  needs: Target[];
  /** The nodes that feed the factory, without those that have nothing left. */
  nodes: number[];
  /** What these give at the chosen speed. */
  output: Rates;
  /** What others take from the same nodes. */
  claims: NodeClaims;
  miner: MinerTier;
  speed: number;
  /** Water a minute. It comes from any shore, so it needs no node. */
  water: number;
}

/** The miners and extractors a plan needs, and the power they take. */
export function planMining({ needs, nodes, output, claims, miner, speed, water }: MiningOptions): Mining {
  const mined = needs.map(({ id, rate }): MinedItem => {
    const mine = nodes.map((i) => NODES[i]).filter((n) => n.item === id);
    const isEstimate = !mine.length;
    const isWell = !OPEN_NODE_ITEMS.has(id);
    const normal = nodeOutput({ item: id, purity: 1, well: isWell }, miner, speed);
    const guess = Math.max(1, Math.ceil(rate / normal - 1e-6));
    const inWells = mine.filter((n) => n.well);
    const kindOf = (tier: MinerTier) => (isFluid(id) ? 'Oil Extractor' : `Miner Mk.${tier}`);
    const kindAt = (n: ResourceNode) => kindOf(minerAt(n, claims, miner));

    const shared = sumOf(mine, (n) => claims[n.index]?.used ?? 0);
    const most = output[id] + shared;
    // Others count on this plan to use up the nodes it has for itself, so with more than one it can't slow them all down.
    const used = shared && mine.length > 1 ? most : Math.min(rate + shared, most);
    const clock = isEstimate
      ? speed * Math.min(1, rate / (guess * normal))
      : Math.min(MAX_CLOCK, used / sumOf(mine, (n) => nodeOutput(n, minerAt(n, claims, miner))));
    const shards = shardsFor(clock);
    const on = (machine: string, nodes: ResourceNode[], shardsEach = shards): Machines => ({
      machine,
      count: nodes.length,
      shards: shardsEach,
      nodes: nodes.map((n) => n.index),
    });
    const open = mine.filter((n) => !n.well);
    const known = [
      ...[...new Set(open.map(kindAt))].sort().map((kind) =>
        on(
          kind,
          open.filter((n) => kindAt(n) === kind),
        ),
      ),
      // The pressurizer sets the speed for the whole well, so only that takes shards.
      on(PRESSURIZER, wellsOf(inWells)),
      on(WELL_EXTRACTOR, inWells, 0),
    ];
    const guessed: Machines[] = isWell
      ? [
          { machine: PRESSURIZER, count: Math.ceil(guess / WELL_NODES), shards },
          { machine: WELL_EXTRACTOR, count: guess, shards: 0 },
        ]
      : [{ machine: kindOf(miner), count: guess, shards }];
    const machines = isEstimate ? guessed : known.filter((m) => m.count);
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
