import { NODES } from '../../data/world';
import type { Suggestion } from '../../map/siting';
import type { MapFrame, MapMode } from '../../planner/MapController';
import { isFiltering } from '../../planner/filter';
import type { Factory } from '../../planner/PlanNetwork';
import { isPlaced } from '../../plan/content';
import type { ViewContext } from '../context';
import { whereDragged } from '../people';
import { filterFactories, findPart, type Found } from '../search';
import { frameMap } from './frame';
import { findSpots } from './spots';
import { findLinks, tradesOf, type Link, type Trade } from './trades';

/** What the map and the panel next to it both go by. */
export interface Scene {
  frame: MapFrame & { height: number };
  /** All of them, each where it is right now. The one that is open comes first. */
  factories: Factory[];
  links: Link[];
  /** What goes in and out of the open factory. */
  trades: Trade[];
  /** The best places for the selected plan, until it is placed. */
  suggestions: Suggestion[];
  /** Who makes or uses the selected part, or null without one. */
  partUse: Found[] | null;
  /** The only ones to name: those of the selected part, or what matches the filter. Null without either. */
  found: Factory[] | null;
}

export function readScene(ctx: ViewContext): Scene {
  const { planner, state, others } = ctx;
  const { site } = state;
  const mode: MapMode = !planner.isPlanOpen ? 'overview' : isPlaced(state) ? 'factory' : 'trial';
  // A place that is only tried out is shown as well, but just here.
  const selected = mode === 'overview' ? [] : [{ ...planner.network.current(), at: site }];
  const all = [...selected, ...others];
  // One's own drag counts, and not where someone else has it.
  const factories = planner.map.isDragging
    ? [...selected, ...whereDragged(planner, others)]
    : whereDragged(planner, all);
  const trades = tradesOf(findLinks(ctx, all), state.planId);
  const subject = site ? [site, ...state.nodes.map((i) => NODES[i])] : null;
  const { mapPart, filter } = state;
  const isOverview = mode === 'overview';
  const placed = factories.filter((f) => f.at);
  const partUse = isOverview && mapPart ? findPart(planner.network, placed, mapPart) : null;
  const find = () => {
    if (partUse) return partUse.map((f) => f.factory);
    return isOverview && placed.length && isFiltering(filter) ? filterFactories(planner.network, placed, filter) : null;
  };
  return {
    frame: {
      ...frameMap(
        ctx,
        mode,
        factories.some((f) => f.at),
        subject,
      ),
      ore: ctx.ore,
    },
    factories,
    links: findLinks(ctx, factories),
    trades,
    suggestions: mode === 'trial' ? findSpots(ctx, trades) : [],
    partUse,
    found: find(),
  };
}
