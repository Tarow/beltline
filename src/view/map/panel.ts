import { oreColor } from '../../chart/colors';
import { itemName } from '../../core/catalog';
import { countOf, formatAmount, joinNames } from '../../core/format';
import { MAX_CLOCK } from '../../core/solver';
import type { Rates, Target } from '../../types';
import { NODES } from '../../data/world';
import type { Mining } from '../../map/mining';
import { covers, freeAt, type Suggestion } from '../../map/siting';
import { distance, formatDistance } from '../../map/terrain';
import type { MapFrame } from '../../planner/MapController';
import { NOTICEABLE } from '../../game/flows';
import { isFluid } from '../../core/catalog';
import { label, percent, wholeAmount, type ViewContext } from '../context';
import { shardsOf } from '../progress';
import { buildMiners } from './miners';
import type { Trade } from './trades';

/** "12k", "1.2M". */
const shortAmount = (n: number) => {
  if (n >= 1e6) return `${formatAmount(n / 1e6)}M`;
  return n >= 1e4 ? `${formatAmount(n / 1e3)}k` : formatAmount(n);
};

/** One or two sentences on how things stand. */
function explain(ctx: ViewContext, { looking }: MapFrame, suggestions: Suggestion[]) {
  const { state, nodeUse } = ctx;
  const { site, miner, minerSpeed, nodes } = state;
  const { needs, claims, output } = nodeUse;
  const isFree = (i: number) => freeAt(NODES[i], claims, miner, minerSpeed) > 0;
  const clashing = nodes.filter((i) => !isFree(i));
  const shared = nodes.filter((i) => i in claims);
  const used = nodes.filter((i) => isFree(i) && needs.some((n) => n.id === NODES[i].item));
  const spare = nodes.length - used.length - clashing.length;
  const canMineFaster = (miner < 3 && needs.some((n) => !isFluid(n.id))) || minerSpeed < MAX_CLOCK;
  const advice = canMineFaster ? 'Try better or faster miners, or make less.' : 'Make less, or use other recipes.';

  if (!needs.length) {
    if (!site) return 'This plan needs nothing from a node, so it can go anywhere. Select a place on the map.';
    const freed = `${countOf(spare, 'chosen node')} can go to factories: select “Pick for me”.`;
    return `This plan needs nothing from a node.${spare ? ` ${freed}` : ''}`;
  }
  if (looking || !site) {
    if (!suggestions.length) return 'Nothing is left of the nodes this plan could use.';
    if (suggestions[0].short) return `There aren't enough free nodes on the whole map for this. ${advice}`;
    return 'The best places for everything this plan needs. Or select any place on the map to build there.';
  }
  const lacking = needs.filter((n) => !covers(output[n.id] ?? 0, n.rate));
  const twin = ctx.planner.network.builtAs(ctx.planner.network.current());
  if (twin && !state.shared) return `This plan is built. In your save it is ${twin.name}.`;
  if (!lacking.length) {
    const furthest = Math.max(...used.map((i) => distance(NODES[i], site)));
    // Keeps the number and its unit on one line.
    const reach = formatDistance(furthest).replace(' ', '\u00a0');
    const covered =
      used.length === 1
        ? `1 node covers everything, ${reach} away.`
        : `${countOf(used.length, 'node')} cover everything, up to ${reach} away.`;
    return `${covered} ${spare ? `${countOf(spare, 'node')} no longer needed.` : 'Drag the pin or select nodes to change this.'}`;
  }
  if (!site.auto && shared.length) {
    const [first] = clashing.length ? clashing : shared;
    const { isMined, names } = claims[first];
    const count = countOf(clashing.length || shared.length, 'node');
    const verb = (clashing.length || shared.length) === 1 ? 'is' : 'are';
    return `${count} here ${verb} ${isMined ? 'mined' : 'also planned'} by ${names[0]}${clashing.length ? '' : ', which leaves too little'}. Select others, or “Pick for me”.`;
  }
  const ores = lacking.length > 3 ? `${lacking.length} ores` : joinNames(lacking.map((n) => itemName(n.id)));
  if (!site.auto) {
    const speedHelps = lacking.every((n) => covers(((output[n.id] ?? 0) * MAX_CLOCK) / minerSpeed, n.rate));
    return `Select more nodes for ${ores}${speedHelps ? ', or raise the speed' : ''}.`;
  }
  return `There aren't enough free nodes for ${ores}. ${advice}`;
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

/** The panel next to the map. */
export function buildMapPanel(ctx: ViewContext, frame: MapFrame, suggestions: Suggestion[], trades: Trade[]) {
  const { planner, state, nodeUse, mining } = ctx;
  const { site, ore, allOres, finding } = state;
  const { needs, output } = nodeUse;
  const { looking } = frame;
  const extractors = mining.items.find((m) => m.id === 'water')?.machines[0].count;
  const covered = coverage(needs, output);
  // Amounts have two decimals, so the nodes are rarely used up to the last bit. The smallest one holds back the others.
  const canChange = covered !== null && ctx.targets.every((t) => t.rate * Math.abs(covered - 1) >= 0.01);

  const describeTrade = ({ item, other, isIncoming }: Trade) => {
    const short = isIncoming
      ? (planner.network.supply(item)?.suppliers.find((s) => s.id === other.id)?.short ?? 0)
      : planner.network.flows().shortage(state.planId, item);
    const where = !other.at ? 'Not placed' : !looking && site ? formatDistance(distance(site, other.at)) : '';
    return {
      ...label(item),
      text: `${isIncoming ? 'from' : 'to'} ${other.name}`,
      shortage: short > NOTICEABLE ? `${formatAmount(short)} a minute ${isIncoming ? 'short' : 'too few'}` : '',
      distance: where,
      open: () => planner.map.openFactory(other.id),
    };
  };
  const lost = ctx.solution.order.flatMap((id) =>
    (ctx.supplies[id]?.suppliers ?? [])
      .filter((s) => !s.factory)
      .map((s) => ({
        ...label(id),
        text: 'from one that is gone',
        shortage: `${formatAmount(s.short)} a minute short`,
        distance: '',
        open: () => {},
      })),
  );

  return {
    title: looking ? 'Where to build?' : needs.length ? 'Raw materials' : 'On the map',
    lead: explain(ctx, frame, suggestions),
    isLooking: looking,
    needs: needs.map((n) => {
      const got = output[n.id] ?? 0;
      const isCovered = covers(got, n.rate);
      return {
        ...label(n.id),
        color: oreColor(n.id),
        text: looking || isCovered ? shortAmount(n.rate) : `${shortAmount(got)} of ${shortAmount(n.rate)}`,
        percent: Math.min(100, (got / n.rate) * 100),
        isCovered,
        isOn: frame.ore === n.id,
        toggle: () => planner.setState({ ore: ore === n.id ? null : n.id }),
      };
    }),
    water: extractors ? `Plus ${countOf(extractors, 'water extractor')} on any lake or shore.` : '',
    /** Without a spot to suggest, for people who don't point at the map. */
    inMiddle: looking && !suggestions.length ? () => planner.map.placeInMiddle() : null,
    keepPlace: finding && site ? () => planner.map.keepPlace() : null,
    findPlace: () => planner.map.findPlace(),
    clearPlace: () => planner.map.clearPlace(),
    nodeActions:
      !looking && (needs.length || state.nodes.length)
        ? {
            // Only when the nodes give more, or less, than the plan takes.
            makeMost: canChange ? () => planner.makeMost() : null,
            pickNearest: site?.auto
              ? null
              : () => {
                  if (!site) return;
                  planner.change({ site: { ...site, auto: true }, mapView: frame.view });
                  planner.focus.rescue('.acts button:not(:disabled)');
                },
          }
        : null,
    ...buildMiners(needs, state, (patch) => planner.change({ ...patch, mapView: frame.view, spot: null })),
    // What the speed costs. It stays in place while looking for one, so the panel doesn't jump.
    mining: needs.length && !looking ? describeMining(mining) : '',
    trades: looking ? [] : [...trades.map(describeTrade), ...lost],
    /** What the rings around nodes mean, once there are any. */
    rings: [
      { id: 'mined', name: 'Mined' },
      { id: 'planned', name: 'Planned' },
    ].filter(({ id }) => Object.values(nodeUse.claims).some((c) => (id === 'mined') === c.isMined)),
    allOres: { isOn: allOres, toggle: () => planner.setState({ allOres: !allOres }) },
  };
}
