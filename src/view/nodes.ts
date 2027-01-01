import { isFluid } from '../core/catalog';
import { countOf, formatAmount, joinNames } from '../core/format';
import { NODES } from '../data/world';
import type { Mining } from '../map/mining';
import { covers } from '../map/siting';
import { distance, formatDistance } from '../map/terrain';
import { SPEEDS } from '../plan/content';
import { shardsOf } from '../plan/progress';
import type { ItemId, MinerTier } from '../types';
import { percent, wholeAmount, type ViewContext } from './context';

/** The view stays where it is, or it would follow the nodes. */
const keepingView = ({ planner }: ViewContext) =>
  planner.isOnMap && planner.map.frame ? { mapView: planner.map.frame.view } : {};

/** What the plan takes from the map, next to what goes in. Null if that is nothing. */
export function buildNodesPart(ctx: ViewContext) {
  const { planner, state, nodeUse, narrow } = ctx;
  const { isOnMap } = planner;
  if (state.shared || !nodeUse.needs.length || (!state.site && !isOnMap)) return null;
  return {
    /** On a small screen, all of this is below the map. */
    isBelowMap: isOnMap && narrow,
    lead: isOnMap ? explainNodes(ctx) : '',
    sharedText: explainShared(ctx),
    picking:
      isOnMap && state.isTrial && state.site
        ? { isOn: state.autoNodes, toggle: () => planner.map.pickForMe(!state.autoNodes) }
        : null,
    mining: buildMining(ctx),
  };
}

/** How far the nodes of a raw material go. Null without a place, or if the plan takes none. */
export function coverageOf({ state, nodeUse: { needs, output } }: ViewContext, id: ItemId) {
  const need = needs.find((n) => n.id === id);
  if (!need || !state.site || state.shared) return null;
  const got = output[id] ?? 0;
  const count = state.nodes.filter((i) => NODES[i].item === id).length;
  const isEnough = covers(got, need.rate);
  return {
    note: !got ? 'No node yet' : countOf(count, 'node') + (isEnough ? '' : `, ${formatAmount(got)}`),
    short: got && !isEnough ? need.rate - got : 0,
    percent: Math.min(100, (got / need.rate) * 100),
    isEnough,
  };
}

/** The miners, how fast they may run and what that costs. */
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
    summary: miners ? `Mk.${miner}, up to ${speed}` : `Up to ${speed}`,
    miners,
    speeds: SPEEDS.map((s) => ({
      name: percent(s),
      isOn: s === minerSpeed,
      pick: () => {
        if (s !== minerSpeed) change({ minerSpeed: s });
      },
    })),
    text: state.site ? describeMining(mining) : '',
  };
}

function explainNodes({ state, nodeUse }: ViewContext) {
  const { nodes, site } = state;
  const { needs, output } = nodeUse;
  if (!site) return '';
  if (!needs.every((n) => covers(output[n.id] ?? 0, n.rate))) return 'Select nodes on the map';
  const used = nodes.filter((i) => needs.some((n) => n.id === NODES[i].item));
  const spare = nodes.length - used.length;
  const furthest = Math.max(...used.map((i) => distance(NODES[i], site)));
  // Keeps the number and its unit on one line.
  const reach = formatDistance(furthest).replace(' ', '\u00a0');
  const covered = `${countOf(used.length, 'node')}, ${used.length > 1 ? 'up to ' : ''}${reach} away`;
  return spare ? `${covered}. ${spare} not needed.` : covered;
}

/** Two people can take the same node at once. Both keep it, so both have to know. */
function explainShared({ planner, state, owners }: ViewContext) {
  const shared = state.nodes.filter((i) => i in owners);
  if (!shared.length) return '';
  const names = [...new Set(shared.map((i) => planner.network.find(owners[i])!.name))];
  return `${countOf(shared.length, 'node')} also used by ${joinNames(names)}`;
}

/** "71 MW, 10 power shards, up to 200%". The speed is only a limit, so this says what is used. */
const describeMining = ({ items, power }: Mining) => {
  const known = items.filter((m) => !m.isEstimate);
  if (!known.length) return '';
  const shards = known.reduce((sum, m) => sum + shardsOf(m), 0);
  return `${wholeAmount(power)} MW${shards ? `, ${countOf(shards, 'power shard')}` : ''}, up to ${percent(Math.max(...known.map((m) => m.clock)))}`;
};
