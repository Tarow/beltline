import { oreColor } from '../../chart/colors';
import { isFluid, itemIcon, itemName } from '../../core/catalog';
import { formatAmount, joinNames } from '../../core/format';
import type { ItemId } from '../../types';
import { BELT_SPEEDS, PIPE_SPEEDS } from '../../data/buildCosts';
import { NODES, type ResourceNode } from '../../data/world';
import { freeAt, minerAt, nodeOutput } from '../../map/siting';
import { distance, formatDistance } from '../../map/terrain';
import type { MapFrame } from '../../planner/MapController';
import type { ViewContext } from '../context';

const PURITY_NAMES = ['Impure', 'Normal', 'Pure'];
/** Zoomed in further than this, nodes show their picture. */
const PICTURE_ZOOM = 0.2;
/** Panning moves the whole layer, so the nodes are only worked out again after this many pixels. */
const TILE = 240;

export interface NodeLayer {
  chosen: Set<number>;
  wanted: Set<ItemId>;
  highlighted: ItemId | null;
  /** The chosen nodes are only a suggestion. */
  isPreview: boolean;
}
export interface MapNode {
  index: number;
  x: number;
  y: number;
  icon: string;
  color: string;
  isOn: boolean;
  hasPicture: boolean;
  purity: number;
  dotSize: number;
  opacity: number;
  /** What others do with it. */
  use: 'planned' | 'mined' | undefined;
  layer: number;
  isTabStop: boolean;
  label: string;
}

const nodeName = (n: ResourceNode) => `${PURITY_NAMES[n.purity]} ${itemName(n.item)}`;

/** "120 a minute", or what others leave of that. */
function describeClaim({ state: { miner, minerSpeed }, nodeUse: { claims } }: ViewContext, n: ResourceNode) {
  const claim = claims[n.index];
  const amount = (rate: number) => formatAmount(rate);
  if (!claim) return `${amount(nodeOutput(n, miner, minerSpeed))} a minute`;
  const free = freeAt(n, claims, miner, minerSpeed);
  const names = claim.names.length > 2 ? `${claim.names.length} others` : joinNames(claim.names);
  const left = free ? `${amount(free)} of ${amount(free + claim.used)} a minute left` : 'nothing left';
  return `${claim.isMined ? 'mined' : 'planned'} by ${names}, ${left}`;
}

/** The nodes in or near the part that is in sight. */
export function buildNodes(ctx: ViewContext, frame: MapFrame & { height: number }, layer: NodeLayer): MapNode[] {
  const { planner, state, width, narrow, nodeUse } = ctx;
  const { chosen, wanted, highlighted, isPreview } = layer;
  const { claims } = nodeUse;
  const { view, looking, height } = frame;
  const { k } = view;
  const tile = [Math.floor(view.x / TILE), Math.floor(view.y / TILE)];
  const { allOres, tip, miner, minerSpeed } = state;
  const key = [
    k,
    tile,
    width,
    height,
    [...chosen],
    claims,
    [...wanted],
    highlighted,
    allOres,
    tip,
    miner,
    minerSpeed,
    looking,
    isPreview,
  ];

  return planner.cache.latest('map nodes', key, () => {
    const isNear = (x: number, y: number) =>
      x > -TILE - 40 && x < width + TILE + 40 && y > -TILE - 40 && y < height + TILE + 40;
    const isShown = (n: ResourceNode) => wanted.has(n.item) || allOres || n.index in claims || chosen.has(n.index);
    const hasPicture = k > PICTURE_ZOOM;
    return NODES.filter((n) => isShown(n) && isNear(view.x + n.x * k, view.y + n.y * k)).map((n): MapNode => {
      const isOn = chosen.has(n.index);
      const claim = claims[n.index];
      const free = freeAt(n, claims, miner, minerSpeed);
      const isWanted = wanted.has(n.item);
      const x = view.x + n.x * k;
      const y = view.y + n.y * k;
      const opacity = () => {
        if (highlighted && n.item !== highlighted) return 0.18;
        if (isOn) return free && isWanted ? 1 : 0.5;
        if (!free) return 0.4;
        if (!isWanted) return 0.45;
        return isPreview ? 0.4 : 1;
      };
      const use = claim && (claim.isMined ? 'mined' : 'planned');
      const isInSight = x > (narrow ? 0 : 330) && x < width && y > 0 && y < height;
      return {
        index: n.index,
        x: n.x * k,
        y: n.y * k,
        icon: itemIcon(n.item),
        color: oreColor(n.item),
        isOn,
        hasPicture,
        purity: n.purity,
        dotSize: 7 + n.purity * 2 + (isOn ? 3 : 0),
        opacity: opacity(),
        use,
        layer: tip === n.index ? 3 : isOn ? 2 : 1,
        isTabStop: hasPicture && (!highlighted || n.item === highlighted) && (isOn || (isWanted && isInSight)),
        label: `${nodeName(n)}, ${describeClaim(ctx, n)}`,
      };
    });
  });
}

/** What happens when a node is selected: it is taken, given back, or used as the place to build. */
export function selectNode({ planner, state, nodeUse }: ViewContext, index: number, looking: boolean) {
  const n = NODES[index];
  if (looking) planner.map.placeNear(n);
  else if (
    state.nodes.includes(index) ||
    (nodeUse.needs.some((need) => need.id === n.item) && freeAt(n, nodeUse.claims, state.miner, state.minerSpeed) > 0)
  )
    planner.map.toggleNode(index);
}

/** A miner has one way out, so a slow belt holds back what it gives. */
const beltNote = ({ state, mining, nodeUse }: ViewContext, n: ResourceNode) => {
  const { gear, miner, minerSpeed, nodes } = state;
  const speeds = isFluid(n.item) ? PIPE_SPEEDS : BELT_SPEEDS;
  const have = isFluid(n.item) ? gear.pipe : gear.belt;
  // A node in use gives what its miner is set to.
  const clock = nodes.includes(n.index) ? mining.items.find((m) => m.id === n.item)?.clock : undefined;
  const output = nodeOutput(n, minerAt(n, nodeUse.claims, miner), clock ?? minerSpeed) - 1e-6;
  if (!have || output <= speeds[have - 1]) return '';
  return `, needs a Mk.${speeds.findIndex((s) => s >= output) + 1} ${isFluid(n.item) ? 'pipe' : 'belt'}`;
};

/** The note next to the node under the pointer. */
export function buildTip(ctx: ViewContext, { view, looking }: MapFrame) {
  const { state, nodeUse, width, narrow } = ctx;
  if (state.tip === null) return null;
  const n = NODES[state.tip];
  const text = describeClaim(ctx, n);
  const isUsedUp = !freeAt(n, nodeUse.claims, state.miner, state.minerSpeed);
  const isMine = state.nodes.includes(n.index);
  const isWanted = nodeUse.needs.some((need) => need.id === n.item);
  const explain = () => {
    if (looking) return 'Select to build here.';
    if (isMine) return `${isWanted ? '' : 'No longer needed. '}Select to give it back.`;
    if (isUsedUp) return '';
    return isWanted ? 'Select to use it.' : 'Not needed here.';
  };
  const y = view.y + n.y * view.k;
  return {
    x: Math.max(narrow ? 140 : 440, Math.min(width - 140, view.x + n.x * view.k)),
    y,
    isBelow: y < 170,
    title: nodeName(n),
    rate: `${text[0].toUpperCase()}${text.slice(1)}${n.well ? ', part of a well' : beltNote(ctx, n)}`,
    note: (looking || !state.site ? '' : `${formatDistance(distance(n, state.site))} away. `) + explain(),
  };
}
