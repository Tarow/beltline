import { isFluid, isRaw } from '../core/catalog';
import { isBroughtIn, TINY } from '../core/solver';
import type { Incoming, ItemId, MinerTier, Point, Solution, Target } from '../types';
import { NODES, type ResourceNode } from '../data/world';
import { distance, isDry, nearbyLand, pointAround } from './terrain';

const MINER_RATES = [60, 120, 240];
const OIL_EXTRACTOR_RATE = 120;
const WELL_RATE = 60;
export const WATER_EXTRACTOR_RATE = 120;
const PURITY_FACTOR = [0.5, 1, 2];
/** Closer than this, a factory would stand on top of the node. */
const NODE_CLEARANCE = 45;
const MAX_SUGGESTIONS = 3;

const ITEMS_ON_MAP = new Set(NODES.map((n) => n.item));

/** What one node gives a minute. `speed` is how fast its miner or extractor runs: 1 is 100%. */
export const nodeOutput = (node: Pick<ResourceNode, 'item' | 'purity' | 'well'>, miner: MinerTier, speed = 1) => {
  const rate = node.well ? WELL_RATE : isFluid(node.item) ? OIL_EXTRACTOR_RATE : MINER_RATES[miner - 1];
  return rate * PURITY_FACTOR[node.purity] * speed;
};
export const covers = (output: number, need: number) => output >= need - 1e-6 * Math.max(1, need);

/** What others take from a node. */
export interface NodeClaim {
  names: string[];
  /** A minute, all of them together. */
  used: number;
  /** The best miner that stands or is planned there. */
  miner: MinerTier;
  /** The most that one of them gives a minute. */
  most: number;
  /** Whether one stands there already. */
  isMined: boolean;
}
/** By the place of the node in `NODES`. */
export type NodeClaims = Record<number, NodeClaim>;

/** With less left than this part of its output, a node counts as used up. */
const WORTHWHILE = 0.1;
/** Sharing a node means work at someone else's miner, so a whole one may be this much further away, in metres. */
const SHARING_DETOUR = 500;
/** A resource well takes a pressurizer, which comes late in the game and is expensive. */
const WELL_DETOUR = 2000;
/** A miner that stands already is worth a belt that is this much longer. */
const BUILT_BONUS = 1000;

/** What a node still has to give a minute, with the best miner that anyone has or plans there. */
export function freeAt(node: ResourceNode, claims: NodeClaims, miner: MinerTier, speed = 1) {
  const output = nodeOutput(node, miner, speed);
  const claim = claims[node.index];
  if (!claim) return output;
  const most = Math.max(output, claim.most);
  const free = most - claim.used;
  return free < most * WORTHWHILE ? 0 : free;
}

/** A node holds one miner, so everyone who shares it uses the best one. */
export const minerAt = (node: ResourceNode, claims: NodeClaims, miner: MinerTier) =>
  Math.max(miner, claims[node.index]?.miner ?? 1) as MinerTier;

/** The raw materials this plan takes from nodes, the largest amount first. */
export const nodeNeeds = ({ nodes, order }: Solution, imports: Incoming): Target[] =>
  order
    .filter(
      (id) =>
        isRaw(id) && !isBroughtIn(imports, id) && ITEMS_ON_MAP.has(id) && !nodes[id].made && nodes[id].rate > TINY,
    )
    .map((id) => ({ id, rate: nodes[id].rate }))
    .sort((a, b) => b.rate - a.rate);

/** What all nodes together still have to give. */
export const freeOutput = (item: ItemId, claims: NodeClaims, miner: MinerTier, speed = 1) =>
  NODES.filter((n) => n.item === item).reduce((sum, n) => sum + freeAt(n, claims, miner, speed), 0);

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

/**
 * The nearest free nodes that cover every need, without any that turn out not to be needed.
 *
 * @param built nodes with a miner of this factory, which it keeps unless they are too far away
 */
export function pickNodes(
  needs: Target[],
  at: Point,
  claims: NodeClaims,
  miner: MinerTier,
  speed = 1,
  built: number[] = [],
): PickedNodes {
  const all: Candidate[] = [];
  let short = 0;
  needs.forEach(({ id, rate }) => {
    const effort = ({ node, distance }: Candidate) =>
      built.includes(node.index)
        ? distance - BUILT_BONUS
        : distance + (node.index in claims ? SHARING_DETOUR : 0) + (node.well ? WELL_DETOUR : 0);
    const nearest = NODES.filter((n) => n.item === id)
      .map((node) => ({ node, distance: distance(node, at), output: freeAt(node, claims, miner, speed) }))
      .filter((c) => c.output > 0)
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
        if (built.includes(candidate.node.index) || !covers(sum - candidate.output, rate)) return;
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
  claims: NodeClaims;
  miner: MinerTier;
  speed?: number;
  /** Where the factory stands already, which is not suggested again. */
  current?: Point | null;
  /** Connected factories. Of two places that are about as good, the one closer to these comes first. */
  connected?: Point[];
}

/**
 * The three tightest places for a factory. Tries every node the plan could use as a starting point and moves to the
 * middle of what it would take from there.
 */
export function suggestSites({
  needs,
  claims,
  miner,
  speed = 1,
  current,
  connected = [],
}: SuggestOptions): Suggestion[] {
  const pick = (at: Point) => pickNodes(needs, at, claims, miner, speed);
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
  const found = NODES.filter((n) => wanted.has(n.item) && freeAt(n, claims, miner, speed) > 0).map((n): Suggestion => {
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
    if (best.length === MAX_SUGGESTIONS || (current && distance(current, f.at) < 400)) return;
    if (best.every((b) => distance(b.at, f.at) > 700 && !f.nodes.some((i) => b.nodes.includes(i)))) best.push(f);
  });
  // Plans that need most of the map have only one sensible answer.
  return best.length ? best : found.slice(0, 1);
}
