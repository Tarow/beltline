import { isFluid } from '../core/catalog';
import { countOf, joinNames } from '../core/format';
import { NODES } from '../data/world';
import type { Mining } from '../map/mining';
import { covers } from '../map/siting';
import { SPEEDS } from '../plan/content';
import { shardsOf } from '../plan/progress';
import type { ItemId, MinerTier } from '../types';
import { label, percent, type ViewContext } from './context';

/** The view stays where it is, or it would follow the nodes. */
const keepingView = ({ planner }: ViewContext) =>
  planner.isOnMap && planner.map.frame ? { mapView: planner.map.frame.view } : {};

/** What the plan takes from the map, next to what goes in. Null if that is nothing. */
export function buildNodesPart(ctx: ViewContext) {
  const { planner, state, nodeUse, narrow } = ctx;
  const { isOnMap } = planner;
  const unneeded = buildUnneeded(ctx);
  const hasNeeds = nodeUse.needs.length > 0;
  if (state.shared || !(hasNeeds || unneeded.length) || (!state.site && !isOnMap)) return null;
  return {
    /** On a small screen, all of this is below the map. */
    isBelowMap: isOnMap && narrow,
    lead: isOnMap ? explainNodes(ctx) : '',
    sharedText: explainShared(ctx),
    mining: hasNeeds ? buildMining(ctx) : null,
    unneeded,
  };
}

/** Nodes that the plan has but takes nothing from, such as after a change to what it makes. */
function buildUnneeded(ctx: ViewContext) {
  const { planner, state, nodeUse } = ctx;
  const unneeded = state.nodes.filter((i) => !nodeUse.needs.some((n) => n.id === NODES[i].item));
  return [...new Set(unneeded.map((i) => NODES[i].item))].map((id) => {
    const count = countOf(unneeded.filter((i) => NODES[i].item === id).length, 'node');
    return {
      ...label(id),
      count,
      removeLabel: `Remove ${count} with ${label(id).name}`,
      remove: () => {
        planner.change({
          autoNodes: false,
          nodes: state.nodes.filter((i) => NODES[i].item !== id),
          ...keepingView(ctx),
        });
        planner.focus.rescue('.add-goal');
      },
    };
  });
}

/** How far the nodes of a raw material go. Null without a place, or if the plan takes none. */
export function coverageOf({ state, nodeUse: { needs, output } }: ViewContext, id: ItemId) {
  const need = needs.find((n) => n.id === id);
  if (!need || !state.site || state.shared) return null;
  const got = output[id] ?? 0;
  const count = state.nodes.filter((i) => NODES[i].item === id).length;
  const isEnough = covers(got, need.rate);
  return {
    note: !got ? 'No node yet' : countOf(count, 'node'),
    short: got && !isEnough ? need.rate - got : 0,
    percent: Math.min(100, (got / need.rate) * 100),
    isEnough,
  };
}

/** The miners, how fast they may run and the shards that takes. */
function buildMining(ctx: ViewContext) {
  const { planner, state, nodeUse, mining } = ctx;
  const { miner, minerSpeed } = state;
  const change = (patch: { miner: MinerTier } | { minerSpeed: number }) =>
    planner.change({ ...patch, ...keepingView(ctx) });
  const miners = nodeUse.needs.some((n) => !isFluid(n.id))
    ? ([1, 2, 3] as MinerTier[]).map((tier) => ({
        name: `Mk.${tier}`,
        isOn: miner === tier,
        pick: () => {
          if (miner !== tier) change({ miner: tier });
        },
      }))
    : null;
  const speed = percent(minerSpeed);
  return {
    title: miners ? 'Miners' : 'Extractors',
    summary: miners ? `Mk.${miner}, ${speed}` : speed,
    miners,
    speeds: SPEEDS.map((s) => ({
      name: percent(s),
      isOn: s === minerSpeed,
      pick: () => {
        if (s !== minerSpeed) change({ minerSpeed: s });
      },
    })),
    text: state.site ? shardsText(mining) : '',
  };
}

function explainNodes({ state, nodeUse }: ViewContext) {
  const { needs, output } = nodeUse;
  const isCovered = needs.every((n) => covers(output[n.id] ?? 0, n.rate));
  return state.site && !isCovered ? 'Select nodes on the map' : '';
}

/** Two people can take the same node at once. Both keep it, so both have to know. */
function explainShared({ planner, state, owners }: ViewContext) {
  const shared = state.nodes.filter((i) => i in owners);
  if (!shared.length) return '';
  const names = [...new Set(shared.map((i) => planner.network.find(owners[i])!.name))];
  return `${countOf(shared.length, 'node')} also used by ${joinNames(names)}`;
}

const shardsText = ({ items }: Mining) => {
  const shards = items.filter((m) => !m.isEstimate).reduce((sum, m) => sum + shardsOf(m), 0);
  return shards ? countOf(shards, 'power shard') : '';
};
