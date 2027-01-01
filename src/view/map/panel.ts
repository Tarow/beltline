import { isFluid, isRaw } from '../../core/catalog';
import { byName, countOf, formatAmount } from '../../core/format';
import { NODES } from '../../data/world';
import { nodeOutput, type Suggestion } from '../../map/siting';
import { NOTICEABLE } from '../../plan/flows';
import type { NodeUse } from '../../plan/nodeUse';
import type { Factory } from '../../planner/PlanNetwork';
import type { ItemId, Rates, Target } from '../../types';
import { balanceOf, lacksOf } from '../balance';
import { amountText, label, rateText, wholeAmount, type ViewContext } from '../context';
import { SEARCH_FROM, type Found } from '../search';
import type { Scene } from './scene';

/** What the panel says about the map: the world with all factories, or places for the plan that is open. */
export function buildMapPanel(ctx: ViewContext, scene: Scene) {
  const { planner, state, owners } = ctx;
  const { frame, factories } = scene;
  const { mode } = frame;
  const { allOres, overviewOpen, mapPart, mapQuery } = state;
  const picked = mode === 'overview' ? buildPicked(ctx) : null;
  return {
    /** Where there is no room next to the map. Closed, its button says what the map is searched for. */
    overlay: frame.isOverlaid
      ? {
          isOpen: overviewOpen,
          name: picked ? picked.text : mapPart ? label(mapPart).name : mapQuery.trim() || 'Overview',
          open: () => planner.map.showOverview(true),
          close: () => planner.map.showOverview(false),
        }
      : null,
    overview: mode === 'overview' && !picked ? buildOverview(ctx, scene) : null,
    picked,
    places: buildPlaces(ctx, scene),
    allOres: {
      name: mode === 'overview' ? 'Ore nodes' : 'Other ores',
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
    lead: 'Select an empty place or ore nodes to add a factory.',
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

/** The nodes that were selected for a new factory, and what they give. Null without any. */
function buildPicked({ planner, state, owners }: ViewContext) {
  const { miner, minerSpeed } = state;
  const nodes = state.picked.filter((i) => !(i in owners)).map((i) => NODES[i]);
  if (!nodes.length) return null;
  const rows = [...new Set(nodes.map((n) => n.item))].map((id) => {
    const own = nodes.filter((n) => n.item === id);
    return { id, count: own.length, rate: own.reduce((sum, n) => sum + nodeOutput(n, miner, minerSpeed), 0) };
  });
  return {
    title: countOf(nodes.length, 'node'),
    text: rows.map((r) => amountText(r.id, r.rate)).join(', '),
    rows: rows.map((r) => ({ ...label(r.id), text: countOf(r.count, 'node'), amount: rateText(r.id, r.rate) })),
    miner: rows.some((r) => !isFluid(r.id)) ? `With Miners Mk.${miner}` : '',
    clear: () => planner.map.offerPlace(null),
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

/** Where a quick plan can go. Null for a factory, which has its place. */
function buildPlaces({ planner, state, nodeUse }: ViewContext, { frame, suggestions }: Scene) {
  if (frame.mode !== 'trial') return null;
  return {
    lead: explainSearch(nodeUse, suggestions),
    /** A spot comes with its nodes, so selecting one turns this on again. */
    picking:
      state.site && nodeUse.needs.length
        ? { isOn: state.autoNodes, toggle: () => planner.map.pickForMe(!state.autoNodes) }
        : null,
    /** Without a spot to suggest, for people who don't point at the map. */
    inMiddle: suggestions.length || state.site ? null : () => planner.map.placeInMiddle(),
  };
}

function explainSearch({ needs }: NodeUse, suggestions: Suggestion[]) {
  if (!needs.length) return 'No nodes needed. Select any place on the map.';
  if (!suggestions.length) return 'No free nodes left for this plan.';
  if (suggestions[0].short) return 'Not enough free nodes.';
  return 'Select a spot, or any place on the map.';
}
