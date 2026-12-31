import { oreColor } from '../../chart/colors';
import { isFluid, itemName, POWER } from '../../core/catalog';
import { countOf, formatAmount, joinNames } from '../../core/format';
import { MAX_CLOCK, TINY } from '../../core/solver';
import type { ItemId, Rates, Target } from '../../types';
import { NODES } from '../../data/world';
import type { Mining } from '../../map/mining';
import { covers, type Suggestion } from '../../map/siting';
import { distance, formatDistance } from '../../map/terrain';
import type { MapFrame } from '../../planner/MapController';
import { NOTICEABLE } from '../../plan/flows';
import { shardsOf } from '../../plan/progress';
import { amountText, label, percent, wholeAmount, type ViewContext } from '../context';
import { progressText } from '../progress';
import { buildMiners } from './miners';
import type { Scene } from './scene';
import type { Trade } from './trades';

/** "12k", "1.2M". */
const shortAmount = (n: number) => {
  if (n >= 1e6) return `${formatAmount(n / 1e6)}M`;
  return n >= 1e4 ? `${formatAmount(n / 1e3)}k` : formatAmount(n);
};

/** The panel next to the map: what can be done here, places for a plan, or the selected factory. */
export function buildMapPanel(ctx: ViewContext, scene: Scene) {
  const { planner, state, owners } = ctx;
  const { frame, factories } = scene;
  const { mode } = frame;
  const { allOres } = state;
  return {
    overview: mode === 'overview' ? buildOverview(ctx, factories.filter((f) => f.at).length) : null,
    search: mode === 'looking' ? buildSearch(ctx, scene) : null,
    factory: mode === 'factory' ? buildFactory(ctx, scene) : null,
    allOres: {
      name: mode === 'overview' ? 'Show all ores' : 'Show other ores',
      isOn: allOres,
      toggle: () => planner.setState({ allOres: !allOres }),
    },
    hasUsedNodes: Object.keys(owners).length > 0,
    hasUnbuilt: factories.some((f) => {
      const { done, total } = planner.network.progress(f.id);
      return !!f.at && done < total;
    }),
  };
}

function buildOverview({ planner }: ViewContext, count: number) {
  const { made, used } = planner.network.power();
  const usedText = `ses ${wholeAmount(used)} MW`;
  return {
    power: count ? (made ? `Makes ${wholeAmount(made)} MW, u${usedText}` : `U${usedText}`) : '',
    title: count ? countOf(count, 'factory') : 'Nothing is on the map yet',
    lead: count
      ? 'Select a factory to see what goes in and out, or an empty place to start a new one.'
      : 'Make a plan and add it to the map, or select a place to start a factory right there.',
    newPlan: count
      ? null
      : () => {
          planner.openDialog('picker');
          planner.setState({ picking: 'new', newAt: null });
        },
  };
}

/** Where the selected plan can go. */
function buildSearch(ctx: ViewContext, { frame, suggestions }: Scene) {
  const { planner, state, nodeUse } = ctx;
  return {
    lead: explainSearch(ctx, suggestions),
    /** Without a spot to suggest, for people who don't point at the map. */
    inMiddle: suggestions.length ? null : () => planner.map.placeInMiddle(),
    keepPlace: state.finding ? () => planner.map.keepPlace() : null,
    needs: nodeUse.needs.map((n) => buildNeed(ctx, frame, n)),
    mining: buildMining(ctx, frame),
  };
}

/** The selected factory: what it takes from nodes, and what goes in and out. */
function buildFactory(ctx: ViewContext, { frame, trades }: Scene) {
  const { planner, state, nodeUse, targets, mining } = ctx;
  const { needs, output } = nodeUse;
  const extractors = mining.items.find((m) => m.id === 'water')?.machines[0].count;
  const covered = coverage(needs, output);
  // Amounts have two decimals, so the nodes are rarely used up to the last bit. The smallest one holds back the others.
  const canChange = covered !== null && targets.every((t) => t.rate * Math.abs(covered - 1) >= 0.01);
  const [first, second, ...more] = targets.map((t) => amountText(t.id, t.rate));
  return {
    makes: [first, second, more.length && `${more.length} more`].filter(Boolean).join(', '),
    progress: progressText(planner, state.planId),
    open: () => planner.setState({ page: null, selected: false }),
    lead: explainNodes(ctx),
    sharedText: explainShared(ctx),
    needs: needs.map((n) => {
      const got = output[n.id] ?? 0;
      return {
        ...buildNeed(ctx, frame, n),
        text: got
          ? covers(got, n.rate)
            ? shortAmount(n.rate)
            : `${shortAmount(got)} of ${shortAmount(n.rate)}`
          : `${shortAmount(n.rate)}, not decided`,
        percent: Math.min(100, (got / n.rate) * 100),
        isCovered: covers(got, n.rate),
        isUndecided: !got,
      };
    }),
    water: extractors ? `Plus ${countOf(extractors, 'water extractor')} on any lake or shore.` : '',
    pickNearest: planner.map.nearestNodes() ? () => planner.map.pickNearest() : null,
    /** Only when the nodes give more, or less, than the plan takes. */
    makeMost: canChange ? () => planner.makeMost() : null,
    mining: buildMining(ctx, frame),
    imports: listImports(ctx, trades),
    exports: listExports(ctx, trades),
  };
}

const buildNeed = ({ planner, state: { ore } }: ViewContext, frame: MapFrame, { id, rate }: Target) => ({
  ...label(id),
  color: oreColor(id),
  text: shortAmount(rate),
  isOn: frame.ore === id,
  toggle: () => planner.setState({ ore: ore === id ? null : id }),
});

/** The miners, how fast they may run and what that costs. Null if nothing is mined. */
function buildMining({ planner, state, nodeUse, mining }: ViewContext, { view, mode }: MapFrame) {
  if (!nodeUse.needs.length) return null;
  const { miners, speeds } = buildMiners(nodeUse.needs, state, (patch) =>
    planner.change({ ...patch, mapView: view, spot: null }),
  );
  const speed = percent(state.minerSpeed);
  return {
    title: miners ? 'Miners' : 'Extractors',
    summary: miners ? `Mk.${state.miner}, up to ${speed}` : `Up to ${speed}`,
    miners,
    speeds,
    text: mode === 'factory' ? describeMining(mining) : '',
  };
}

// ---- What goes in and out

interface TradeRow extends ReturnType<typeof label> {
  text: string;
  /** What is missing, which is the only warning here. */
  shortage: string;
  distance: string;
  open: (() => void) | null;
}

function describeTrade({ planner, state }: ViewContext, { item, other, isIncoming, rate, short }: Trade): TradeRow {
  const { network, map } = planner;
  const lack = isIncoming ? short : network.flows().shortage(state.planId, item);
  return {
    ...label(item),
    text: `${formatAmount(rate)} ${isIncoming ? 'from' : 'to'} ${other.name}`,
    shortage: lack > NOTICEABLE ? `${formatAmount(lack)} a minute ${isIncoming ? 'short' : 'too few'}` : '',
    distance: other.at ? formatDistance(distance(state.site!, other.at)) : 'Not on the map yet',
    open: () => void map.openFactory(other.id),
  };
}

function listImports(ctx: ViewContext, trades: Trade[]): TradeRow[] {
  const { solution, supplies, nodes, state } = ctx;
  const rest = Object.keys(state.bring)
    .filter((id) => nodes[id]?.brought > TINY && !supplies[id])
    .map((id) => ({
      ...label(id),
      text: `${formatAmount(nodes[id].brought)}, not decided`,
      shortage: '',
      distance: '',
      open: null,
    }));
  const gone = solution.order.flatMap((id: ItemId) =>
    (supplies[id]?.suppliers ?? [])
      .filter((s) => !s.factory)
      .map((s) => ({
        ...label(id),
        text: 'This source no longer exists',
        shortage: `${formatAmount(s.short)} a minute short`,
        distance: '',
        open: null,
      })),
  );
  return [...trades.filter((t) => t.isIncoming).map((t) => describeTrade(ctx, t)), ...gone, ...rest];
}

/** What others take, and what of the products is still free. */
function listExports(ctx: ViewContext, trades: Trade[]): TradeRow[] {
  const { planner, state, targets } = ctx;
  const flows = planner.network.flows();
  const free = targets
    .filter((t) => t.id !== POWER)
    .map(({ id }) => ({ id, rate: flows.free(state.planId, id) }))
    .filter(({ rate }) => rate > NOTICEABLE)
    .map(({ id, rate }) => ({
      ...label(id),
      text: `${formatAmount(rate)} free`,
      shortage: '',
      distance: '',
      open: null,
    }));
  // What quick plans take reserves nothing, so it is free as well.
  return [...trades.filter((t) => !t.isIncoming && t.other.at).map((t) => describeTrade(ctx, t)), ...free];
}

// ---- How things stand, in one or two sentences

function explainSearch({ state, nodeUse }: ViewContext, suggestions: Suggestion[]) {
  const { miner, minerSpeed } = state;
  const { needs } = nodeUse;
  const canMineFaster = (miner < 3 && needs.some((n) => !isFluid(n.id))) || minerSpeed < MAX_CLOCK;
  const advice = canMineFaster ? 'Try better or faster miners, or make less.' : 'Make less, or use other recipes.';
  if (!needs.length) return 'This plan needs nothing from a node, so it can go anywhere. Select a place on the map.';
  if (!suggestions.length) return 'Nothing is left of the nodes this plan could use.';
  if (suggestions[0].short) return `There aren't enough free nodes on the whole map for this. ${advice}`;
  return 'The best places for everything this plan needs. Or select any place on the map to build there.';
}

function explainNodes({ state, nodeUse }: ViewContext) {
  const { minerSpeed, nodes } = state;
  const { needs, output } = nodeUse;
  const site = state.site!;
  const used = nodes.filter((i) => needs.some((n) => n.id === NODES[i].item));
  const spare = nodes.length - used.length;
  const spareText = spare ? ` ${countOf(spare, 'node')} no longer needed.` : '';

  if (!needs.length) return `This plan needs nothing from a node.${spareText}`;
  const lacking = needs.filter((n) => !covers(output[n.id] ?? 0, n.rate));
  if (!lacking.length) {
    const furthest = Math.max(...used.map((i) => distance(NODES[i], site)));
    // Keeps the number and its unit on one line.
    const reach = formatDistance(furthest).replace(' ', '\u00a0');
    const covered =
      used.length === 1
        ? `1 node covers everything, ${reach} away.`
        : `${countOf(used.length, 'node')} cover everything, up to ${reach} away.`;
    return covered + spareText;
  }
  const ores = lacking.length > 3 ? `${lacking.length} ores` : joinNames(lacking.map((n) => itemName(n.id)));
  const speedHelps = lacking.every((n) => covers(((output[n.id] ?? 0) * MAX_CLOCK) / minerSpeed, n.rate));
  return `Select nodes for ${ores}${speedHelps ? ', or raise the speed' : ', or “Pick for me”'}.`;
}

/** Two people can take the same node at once. Both keep it, so both have to know. */
function explainShared({ planner, state, owners }: ViewContext) {
  const shared = state.nodes.filter((i) => i in owners);
  if (!shared.length) return '';
  const names = [...new Set(shared.map((i) => planner.network.find(owners[i])!.name))];
  return `${countOf(shared.length, 'node')} here ${shared.length === 1 ? 'is' : 'are'} also used by ${joinNames(names)}.`;
}

/** How much of the plan the nodes cover, or null if one of the needs has no node at all. */
const coverage = (needs: Target[], output: Rates) =>
  needs.length && needs.every((n) => output[n.id]) ? Math.min(...needs.map((n) => output[n.id] / n.rate)) : null;

/** "Mining takes 71 MW and 10 power shards, running at up to 200%." The speed is only a limit, so this says what is used. */
const describeMining = ({ items, power }: Mining) => {
  const known = items.filter((m) => !m.isEstimate);
  if (!known.length) return '';
  const shards = known.reduce((sum, m) => sum + shardsOf(m), 0);
  return `Mining takes ${wholeAmount(power)} MW${shards ? ` and ${countOf(shards, 'power shard')}` : ''}, running at up to ${percent(Math.max(...known.map((m) => m.clock)))}.`;
};
