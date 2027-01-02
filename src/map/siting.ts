import { isFluid, isRaw } from '../core/catalog';
import { isBroughtIn, TINY } from '../core/solver';
import type { Incoming, ItemId, MinerTier, Point, Solution, Target } from '../types';
import { NODES, type ResourceNode } from '../data/world';
import { distance, isDry, keepOnMap, nearbyLand, pointAround } from './terrain';

const MINER_RATES = [60, 120, 240];
const OIL_EXTRACTOR_RATE = 120;
const WELL_RATE = 60;
export const WATER_EXTRACTOR_RATE = 120;
const PURITY_FACTOR = [0.5, 1, 2];
/** Closer than this, a factory would stand on top of the node. */
const NODE_CLEARANCE = 45;
const MAX_SUGGESTIONS = 3;

export const ITEMS_ON_MAP = new Set(NODES.map((n) => n.item));

/** What one node gives a minute. `speed` is how fast its miner or extractor runs: 1 is 100%. */
export const nodeOutput = (node: Pick<ResourceNode, 'item' | 'purity' | 'well'>, miner: MinerTier, speed = 1) => {
  const rate = node.well ? WELL_RATE : isFluid(node.item) ? OIL_EXTRACTOR_RATE : MINER_RATES[miner - 1];
  return rate * PURITY_FACTOR[node.purity] * speed;
};
export const covers = (output: number, need: number) => output >= need - 1e-6 * Math.max(1, need);

/** The plan that uses each node, by the place of the node in `NODES`. The others are free. */
export type NodeOwners = Record<number, string>;

/** A resource well takes a pressurizer, which comes late in the game and is expensive. */
const WELL_DETOUR = 2000;

/** The raw materials this plan takes from nodes, the largest amount first. */
export const nodeNeeds = ({ nodes, order }: Solution, imports: Incoming): Target[] =>
  order
    .filter(
      (id) =>
        isRaw(id) && !isBroughtIn(imports, id) && ITEMS_ON_MAP.has(id) && !nodes[id].made && nodes[id].rate > TINY,
    )
    .map((id) => ({ id, rate: nodes[id].rate }))
    .sort((a, b) => b.rate - a.rate);

interface Candidate {
  node: ResourceNode;
  distance: number;
  output: number;
}
export interface PickedNodes {
  nodes: number[];
  /** How many of the needs could not be covered. */
  short: number;
  /** Distance to the furthest one. */
  reach: number;
  all: Candidate[];
}

/** The nearest free nodes that cover every need, without any that turn out not to be needed. */
export function pickNodes(needs: Target[], at: Point, owners: NodeOwners, miner: MinerTier, speed = 1): PickedNodes {
  const all: Candidate[] = [];
  let short = 0;
  needs.forEach(({ id, rate }) => {
    const effort = ({ node, distance }: Candidate) => distance + (node.well ? WELL_DETOUR : 0);
    const nearest = NODES.filter((n) => n.item === id && !(n.index in owners))
      .map((node) => ({ node, distance: distance(node, at), output: nodeOutput(node, miner, speed) }))
      .sort((a, b) => effort(a) - effort(b));
    const picked: Candidate[] = [];
    let sum = 0;
    for (const candidate of nearest) {
      if (covers(sum, rate)) break;
      picked.push(candidate);
      sum += candidate.output;
    }
    picked
      .slice()
      .sort((a, b) => effort(b) - effort(a))
      .forEach((candidate) => {
        if (!covers(sum - candidate.output, rate)) return;
        sum -= candidate.output;
        picked.splice(picked.indexOf(candidate), 1);
      });
    if (!covers(sum, rate)) short++;
    all.push(...picked);
  });
  return {
    nodes: all.map((c) => c.node.index).sort((a, b) => a - b),
    short,
    reach: Math.max(0, ...all.map((c) => c.distance)),
    all,
  };
}

const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);
const siteCost = (p: PickedNodes) => average(p.all.map((c) => c.distance + (c.node.well ? WELL_DETOUR : 0))) + p.reach;
const standsOnNode = (p: PickedNodes) => p.all.some((c) => c.distance < NODE_CLEARANCE);

export interface Suggestion {
  at: Point;
  onNode: boolean;
  reach: number;
  count: number;
  nodes: number[];
  short: number;
  cost: number;
}
interface SuggestOptions {
  needs: Target[];
  owners: NodeOwners;
  miner: MinerTier;
  speed?: number;
  /** Connected factories. Of two places that are about as good, the one closer to these comes first. */
  connected?: Point[];
}

/**
 * The three tightest places for a factory. Tries every node the plan could use as a starting point and moves to the
 * middle of what it would take from there.
 */
export function suggestSites({ needs, owners, miner, speed = 1, connected = [] }: SuggestOptions): Suggestion[] {
  const pick = (at: Point) => pickNodes(needs, at, owners, miner, speed);
  const settle = (start: Point) => {
    let at = start;
    let picked = pick(at);
    for (let i = 0; i < 3 && picked.all.length; i++) {
      const middle = nearbyLand({
        x: Math.round(average(picked.all.map((c) => c.node.x))),
        y: Math.round(average(picked.all.map((c) => c.node.y))),
      });
      const next = pick(middle);
      if (siteCost(next) >= siteCost(picked) - 1) break;
      at = middle;
      picked = next;
    }
    return { at, picked };
  };
  /** Stand beside a node, not on top of it. */
  const stepAside = (spot: { at: Point; picked: PickedNodes }) => {
    if (!standsOnNode(spot.picked)) return spot;
    for (const radius of [65, 100, 150, 200]) {
      const [beside] = [0, 1, 2, 3, 4, 5, 6, 7]
        .map((step) => pointAround(spot.at, radius, step, 8))
        .filter(isDry)
        .map((at) => ({ at, picked: pick(at) }))
        .filter((s) => !standsOnNode(s.picked))
        .sort((a, b) => siteCost(a.picked) - siteCost(b.picked));
      if (beside) return beside;
    }
    return spot;
  };

  const wanted = new Set<ItemId>(needs.map((n) => n.id));
  const found = NODES.filter((n) => wanted.has(n.item) && !(n.index in owners)).map((n): Suggestion => {
    const { at, picked } = stepAside(settle({ x: n.x, y: n.y }));
    return {
      at,
      onNode: standsOnNode(picked),
      reach: picked.reach,
      count: picked.nodes.length,
      nodes: picked.nodes,
      short: picked.short,
      cost: siteCost(picked) + average(connected.map((c) => distance(c, at))) * 0.08,
    };
  });
  found.sort((a, b) => a.short - b.short || Number(a.onNode) - Number(b.onNode) || a.cost - b.cost);

  const best: Suggestion[] = [];
  found.forEach((f) => {
    if (best.length === MAX_SUGGESTIONS) return;
    if (best.every((b) => distance(b.at, f.at) > 700 && !f.nodes.some((i) => b.nodes.includes(i)))) best.push(f);
  });
  // Plans that need most of the map have only one sensible answer.
  return best.length ? best : found.slice(0, 1);
}

/** Closer than this, two factories would stand on each other. */
const FACTORY_CLEARANCE = 70;
/** A place next to a factory, clear of nodes and of the others. */
export function placeBeside(at: Point, others: Point[]): Point {
  const isClear = (p: Point) =>
    others.every((o) => distance(o, p) >= FACTORY_CLEARANCE) && NODES.every((n) => distance(n, p) >= NODE_CLEARANCE);
  for (let radius = 90; radius <= 600; radius += 30)
    for (let step = 0; step < 16; step++) {
      const p = keepOnMap(pointAround(at, radius, step, 16));
      if (isClear(p)) return p;
    }
  return keepOnMap({ x: at.x + (at.x > 0 ? -90 : 90), y: at.y });
}
