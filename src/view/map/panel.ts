import { oreColor } from '../../chart/colors';
import { isFluid, isRaw, POWER } from '../../core/catalog';
import { byName, countOf, formatAmount, joinNames } from '../../core/format';
import { TINY } from '../../core/solver';
import type { ItemId, MinerTier, Rates, Target } from '../../types';
import { NODES } from '../../data/world';
import type { Mining } from '../../map/mining';
import { covers, type Suggestion } from '../../map/siting';
import { distance, formatDistance } from '../../map/terrain';
import type { MapFrame } from '../../planner/MapController';
import type { Factory } from '../../planner/PlanNetwork';
import { NOTICEABLE } from '../../plan/flows';
import { SPEEDS } from '../../plan/content';
import { shardsOf } from '../../plan/progress';
import { balanceOf, lacksOf } from '../balance';
import { amountText, label, percent, rateText, wholeAmount, type ViewContext } from '../context';
import { buildDraft } from '../draft';
import { progressText } from '../progress';
import { SEARCH_FROM, type Found } from '../search';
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
  const { allOres, overviewOpen, mapPart, mapQuery } = state;
  return {
    /** Where there is no room next to the map. Closed, its button says what the map is searched for. */
    overlay: frame.isOverlaid
      ? {
          isOpen: overviewOpen,
          name: mapPart ? label(mapPart).name : mapQuery.trim() || 'Overview',
          open: () => planner.map.showOverview(true),
          close: () => planner.map.showOverview(false),
        }
      : null,
    overview: mode === 'overview' ? buildOverview(ctx, scene) : null,
    factory: mode === 'overview' ? null : buildFactory(ctx, scene),
    allOres: {
      name: mode === 'overview' ? 'All ores' : 'Other ores',
      isOn: allOres,
      toggle: () => planner.setState({ allOres: !allOres }),
    },
    hasUsedNodes: Object.keys(owners).length > 0,
    hasUnbuilt: factories.some((f) => {
      const { done, total, isTracked } = planner.network.progress(f.id);
      const isTrial = mode === 'trial' && f.id === state.planId;
      return !!f.at && !isTrial && isTracked && done < total;
    }),
  };
}

function buildOverview({ planner, state }: ViewContext, { factories, found }: Scene) {
  const { mapQuery, mapPart } = state;
  const placed = factories.filter((f) => f.at);
  const count = placed.length;
  const { made, used } = planner.network.power();
  const usedText = `ses ${wholeAmount(used)} MW`;
  return {
    part: mapPart && found ? buildPart(planner, mapPart, found) : null,
    /** One factory alone has it all in its own panel. */
    parts: count > 1 && !found ? buildParts(planner, placed) : null,
    power: count ? (made ? `Makes ${wholeAmount(made)} MW, u${usedText}` : `U${usedText}`) : '',
    title: count ? countOf(count, 'factory') : 'No factories yet',
    lead: 'Select an empty place to add a factory.',
    search:
      count >= SEARCH_FROM || mapQuery
        ? { text: mapQuery, type: (text: string) => planner.setState({ mapQuery: text }) }
        : null,
    found: found && !mapPart ? listFound(planner, found) : null,
    emptyText: found && !found.length ? `Nothing matches "${mapQuery.trim()}"` : '',
    newPlan: count
      ? null
      : () => {
          planner.openDialog('picker');
          planner.setState({ picking: 'new', newAt: null });
        },
  };
}

/** How much the factories make of each part, what they have left, and what they lack. */
function buildParts(planner: ViewContext['planner'], factories: Factory[]) {
  const { made, short, free } = balanceOf(planner.network, factories);
  const rowsOf = (rates: Rates, describe: (id: ItemId) => { text: string; amount: string; isQuiet: boolean }) =>
    Object.keys(rates)
      .map((id) => ({ ...label(id), ...describe(id), open: () => planner.map.showPart(id) }))
      .sort((a, b) => byName(a.name, b.name));
  const { partsOpen } = planner.state;
  const all = rowsOf(made, (id) => ({
    text: rateText(id, made[id]),
    amount: `${formatAmount(free[id])} free`,
    isQuiet: free[id] <= NOTICEABLE,
  }));
  return {
    short: rowsOf(short, (id) => ({ text: '', amount: formatAmount(short[id]), isQuiet: false })),
    all,
    count: String(all.length),
    isOpen: partsOpen,
    toggle: () => planner.setState({ partsOpen: !partsOpen }),
  };
}

/** Who makes a part and who uses it. */
function buildPart({ network, map }: ViewContext['planner'], id: ItemId, found: Found[]) {
  const flows = network.flows();
  const lackOf = (factory: Factory) => lacksOf(network, factory).find((l) => l.id === id)?.rate;
  const rowsOf = (
    rateOf: (f: Found) => number | undefined,
    describe: (f: Factory) => { text: string; isShort: boolean },
  ) =>
    found
      .flatMap((f) => {
        const rate = rateOf(f);
        const { factory } = f;
        if (rate === undefined) return [];
        return {
          id: factory.id,
          name: factory.name,
          icon: label(factory.products[0]).icon,
          rate: rateText(id, rate),
          ...describe(factory),
          open: () => void map.openFactory(factory.id),
        };
      })
      .sort((a, b) => byName(a.name, b.name));
  const totalOf = (partsOf: (f: Found) => Target[]) =>
    rateText(
      id,
      found.flatMap(partsOf).reduce((sum, t) => sum + t.rate, 0),
    );
  return {
    ...label(id),
    close: () => map.showPart(null),
    groups: [
      {
        title: isRaw(id) ? 'Extracts' : 'Makes',
        total: totalOf((f) => f.makes),
        rows: rowsOf(
          (f) => f.makes[0]?.rate,
          (f) => ({ text: `${formatAmount(flows.free(f.id, id))} free`, isShort: false }),
        ),
      },
      {
        title: 'Uses',
        total: totalOf((f) => f.uses),
        rows: rowsOf(
          (f) => f.uses[0]?.rate,
          (f) => {
            const lack = lackOf(f);
            return { text: lack ? `${formatAmount(lack)} short` : '', isShort: true };
          },
        ),
      },
    ].filter((group) => group.rows.length),
  };
}

/** By why they match. One that makes a part and uses another can be in both. */
function listFound({ map }: ViewContext['planner'], found: Found[]) {
  const rowsOf = (partsOf: (f: Found) => Target[]) =>
    found
      .flatMap((f) => {
        const parts = partsOf(f);
        return parts.length ? [{ factory: f.factory, parts }] : [];
      })
      .sort((a, b) => byName(a.factory.name, b.factory.name))
      .map(({ factory: { id, name }, parts }) => ({
        id,
        name,
        icon: label(parts[0].id).icon,
        text: parts.map((t) => `${label(t.id).name} ${rateText(t.id, t.rate)}`).join(', '),
        open: () => void map.openFactory(id),
      }));
  return [
    { title: 'Makes', rows: rowsOf((f) => f.makes) },
    { title: 'Uses', rows: rowsOf((f) => f.uses) },
    { title: 'By name', rows: rowsOf((f) => (f.makes.length || f.uses.length ? [] : f.factory.targets)) },
  ].filter((group) => group.rows.length);
}

/** Where a quick plan can go. */
function buildTrial(ctx: ViewContext, { suggestions }: Scene) {
  const { planner, state, nodeUse } = ctx;
  return {
    lead: explainSearch(ctx, suggestions),
    /** Without a spot to suggest, for people who don't point at the map. */
    inMiddle: suggestions.length || state.site ? null : () => planner.map.placeInMiddle(),
    picking:
      state.site && nodeUse.needs.length
        ? { isOn: state.autoNodes, toggle: () => planner.map.pickForMe(!state.autoNodes) }
        : null,
  };
}

/** The selected plan: what it takes from nodes, and what goes in and out. */
function buildFactory(ctx: ViewContext, scene: Scene) {
  const { frame, trades } = scene;
  const { planner, state, nodeUse, targets, mining } = ctx;
  const { needs, output } = nodeUse;
  const extractors = mining.items.find((m) => m.id === 'water')?.machines[0].count;
  const covered = coverage(needs, output);
  // Amounts have two decimals, so the nodes are rarely used up to the last bit. The smallest one holds back the others.
  const canChange = covered !== null && targets.every((t) => t.rate * Math.abs(covered - 1) >= 0.01);
  const [first, second, ...more] = targets.map((t) => amountText(t.id, t.rate));
  return {
    makes: [first, second, more.length && `${more.length} more`].filter(Boolean).join(', '),
    trial: frame.mode === 'trial' ? buildTrial(ctx, scene) : null,
    progress: frame.mode === 'trial' ? '' : progressText(planner, state.planId),
    open: () => planner.setState({ page: null, selected: false }),
    draft: buildDraft(ctx),
    lead: explainNodes(ctx),
    sharedText: explainShared(ctx),
    needs: needs.map((n) => {
      const got = output[n.id] ?? 0;
      const need = buildNeed(ctx, frame, n);
      if (!state.site) return { ...need, use: null };
      const use = { percent: Math.min(100, (got / n.rate) * 100), isCovered: covers(got, n.rate), isUndecided: !got };
      return {
        ...need,
        use,
        text: got
          ? covers(got, n.rate)
            ? shortAmount(n.rate)
            : `${shortAmount(got)} of ${shortAmount(n.rate)}`
          : `0 of ${shortAmount(n.rate)}`,
      };
    }),
    water: extractors ? `${needs.length ? 'Plus ' : ''}${countOf(extractors, 'water extractor')}` : '',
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
function buildMining({ planner, state, nodeUse, mining }: ViewContext, { view }: MapFrame) {
  if (!nodeUse.needs.length) return null;
  const { miner, minerSpeed } = state;
  const change = (patch: { miner: MinerTier } | { minerSpeed: number }) => planner.change({ ...patch, mapView: view });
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

// ---- What goes in and out

interface TradeRow extends ReturnType<typeof label> {
  text: string;
  /** What is missing, which is the only warning here. */
  shortage: string;
  distance: string;
  open: (() => void) | null;
}

function describeTrade({ planner, state }: ViewContext, { item, other, isIncoming, rate, short }: Trade): TradeRow {
  return {
    ...label(item),
    text: `${formatAmount(rate)} ${isIncoming ? 'from' : 'to'} ${other.name}`,
    shortage: short ? `${formatAmount(short)} short` : '',
    distance: !other.at ? 'Quick plan' : state.site ? formatDistance(distance(state.site, other.at)) : '',
    open: () => void planner.map.openFactory(other.id),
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
        text: 'Deleted plan',
        shortage: `${formatAmount(s.short)} short`,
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

function explainSearch({ nodeUse }: ViewContext, suggestions: Suggestion[]) {
  const { needs } = nodeUse;
  if (!needs.length) return 'No nodes needed. Select any place on the map.';
  if (!suggestions.length) return 'No free nodes left for this plan.';
  if (suggestions[0].short) return 'Not enough free nodes.';
  return 'Select a spot, or any place on the map.';
}

function explainNodes({ state, nodeUse }: ViewContext) {
  const { nodes } = state;
  const { needs, output } = nodeUse;
  const { site } = state;
  if (!site) return '';
  const used = nodes.filter((i) => needs.some((n) => n.id === NODES[i].item));
  const spare = nodes.length - used.length;

  if (!needs.length) return spare ? `${countOf(spare, 'node')} not needed` : '';
  if (needs.every((n) => covers(output[n.id] ?? 0, n.rate))) {
    const furthest = Math.max(...used.map((i) => distance(NODES[i], site)));
    // Keeps the number and its unit on one line.
    const reach = formatDistance(furthest).replace(' ', '\u00a0');
    const covered = `${countOf(used.length, 'node')}, ${used.length > 1 ? 'up to ' : ''}${reach} away`;
    return spare ? `${covered}. ${spare} not needed.` : covered;
  }
  return 'Select nodes on the map';
}

/** Two people can take the same node at once. Both keep it, so both have to know. */
function explainShared({ planner, state, owners }: ViewContext) {
  const shared = state.nodes.filter((i) => i in owners);
  if (!shared.length) return '';
  const names = [...new Set(shared.map((i) => planner.network.find(owners[i])!.name))];
  return `${countOf(shared.length, 'node')} also used by ${joinNames(names)}`;
}

/** How much of the plan the nodes cover, or null if one of the needs has no node at all. */
const coverage = (needs: Target[], output: Rates) =>
  needs.length && needs.every((n) => output[n.id]) ? Math.min(...needs.map((n) => output[n.id] / n.rate)) : null;

/** "71 MW, 10 power shards, up to 200%". The speed is only a limit, so this says what is used. */
const describeMining = ({ items, power }: Mining) => {
  const known = items.filter((m) => !m.isEstimate);
  if (!known.length) return '';
  const shards = known.reduce((sum, m) => sum + shardsOf(m), 0);
  return `${wholeAmount(power)} MW${shards ? `, ${countOf(shards, 'power shard')}` : ''}, up to ${percent(Math.max(...known.map((m) => m.clock)))}`;
};
