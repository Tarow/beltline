import { countOf } from '../../core/format';
import { suggestSites, type Suggestion } from '../../map/siting';
import { distance, formatDistance, regionName } from '../../map/terrain';
import type { MapFrame } from '../../planner/MapController';
import type { Factory } from '../../planner/PlanNetwork';
import { scaled } from '../../planner/viewport';
import type { ViewContext } from '../context';
import type { Trade } from './trades';

/** The best places for the plan on screen. */
export function findSpots({ planner, state, nodeUse, owners }: ViewContext, trades: Trade[]): Suggestion[] {
  const { needs } = nodeUse;
  const { miner, minerSpeed } = state;
  if (!needs.length) return [];
  const connected = trades.flatMap(({ other }) => (other.at ? [{ x: other.at.x, y: other.at.y }] : []));
  return planner.cache.get(['sites', needs, owners, miner, minerSpeed, connected], () =>
    suggestSites({ needs, owners, miner, speed: minerSpeed, connected }),
  );
}

/** The same as numbers on the map and rows next to it. */
export function buildSpots(
  { planner, state }: ViewContext,
  frame: MapFrame,
  suggestions: Suggestion[],
  others: Factory[],
  trades: Trade[],
) {
  return suggestions.map((s, i) => {
    const isOn = state.site?.x === s.at.x && state.site.y === s.at.y;
    // Told apart by the way to a connected factory, or else to the nearest one.
    const nearest = others.filter((f) => f.at).sort((a, b) => distance(a.at!, s.at) - distance(b.at!, s.at))[0];
    const reference = trades.find((t) => t.other.at)?.other ?? nearest;
    const name = regionName(s.at);
    return {
      ...scaled(s.at, frame.view.k),
      number: i + 1,
      name,
      label: `Spot ${i + 1}, ${name}`,
      text: s.short ? 'Closest, but not enough ore' : `${countOf(s.count, 'node')} within ${formatDistance(s.reach)}`,
      way: reference ? `${formatDistance(distance(reference.at!, s.at))} to ${reference.name}` : '',
      isOn,
      /** Not while nodes are selected by hand, because a click that just misses one would replace them all. */
      isOnMap: !isOn && (!state.site || state.autoNodes),
      pick: () => {
        planner.map.place(s.at, s.nodes);
        planner.map.scrollIntoView();
      },
    };
  });
}
