import { NODES } from '../../data/world';
import type { Suggestion } from '../../map/siting';
import type { MapFrame, MapMode } from '../../planner/MapController';
import type { Factory } from '../../planner/PlanNetwork';
import { isPlaced } from '../../plan/content';
import type { ViewContext } from '../context';
import { whereDragged } from '../people';
import { findPart, searchFactories, type Found } from '../search';
import { frameMap } from './frame';
import { findSpots } from './spots';
import { findLinks, tradesOf, type Link, type Trade } from './trades';

/** What the map and the panel next to it both go by. */
export interface Scene {
  frame: MapFrame & { height: number };
  /** All of them, each where it is right now. The selected one comes first. */
  factories: Factory[];
  links: Link[];
  /** What goes in and out of the selected factory. */
  trades: Trade[];
  /** The best places for the selected plan, until it is placed. */
  suggestions: Suggestion[];
  /** What matches the search or the selected part, or null without one. */
  found: Found[] | null;
}

export function readScene(ctx: ViewContext): Scene {
  const { planner, state, others, nodeUse } = ctx;
  const { site, ore } = state;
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
  const find = () => {
    const { mapPart, mapQuery } = state;
    const placed = factories.filter((f) => f.at);
    if (mapPart) return findPart(planner.network, placed, mapPart);
    return mapQuery.trim() ? searchFactories(planner.network, placed, mapQuery) : null;
  };
  return {
    frame: {
      ...frameMap(
        ctx,
        mode,
        factories.some((f) => f.at),
        subject,
      ),
      ore: nodeUse.needs.some((n) => n.id === ore) ? ore : null,
    },
    factories,
    links: findLinks(ctx, factories),
    trades,
    suggestions: mode === 'trial' ? findSpots(ctx, trades) : [],
    found: mode === 'overview' ? find() : null,
  };
}
