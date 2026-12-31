import { countOf } from '../../core/format';
import { suggestSites, type Suggestion } from '../../map/siting';
import { distance, formatDistance, regionName } from '../../map/terrain';
import type { MapFrame } from '../../planner/MapController';
import type { Factory } from '../../planner/PlanNetwork';
import type { ViewContext } from '../context';
import type { Trade } from './trades';

/** The best places for the plan on screen. */
export function findSpots({ planner, state, nodeUse, owners }: ViewContext, trades: Trade[]): Suggestion[] {
  const { needs } = nodeUse;
  const { miner, minerSpeed, site: current } = state;
  if (!needs.length) return [];
  const connected = trades.flatMap(({ other }) => (other.at ? [{ x: other.at.x, y: other.at.y }] : []));
  return planner.cache.get(['sites', needs, owners, miner, minerSpeed, current, connected], () =>
    suggestSites({ needs, owners, miner, speed: minerSpeed, current, connected }),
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
  const { k } = frame.view;
  return suggestions.map((s, i) => {
    // Told apart by the way to a connected factory, or else to the nearest one.
    const nearest = others.filter((f) => f.at).sort((a, b) => distance(a.at!, s.at) - distance(b.at!, s.at))[0];
    const reference = trades.find((t) => t.other.at)?.other ?? nearest;
    const name = regionName(s.at);
    return {
      x: s.at.x * k,
      y: s.at.y * k,
      number: i + 1,
      name,
      label: `Spot ${i + 1}, ${name}`,
      text: s.short
        ? 'The closest there is, but not enough ore'
        : `${countOf(s.count, 'node')} within ${formatDistance(s.reach)}`,
      way: reference ? `${formatDistance(distance(reference.at!, s.at))} to ${reference.name}` : '',
      isOn: state.spot === i,
      look: () => {
        planner.setState({ spot: i });
        planner.map.glideTo(frame.fitFactory(s.at, s.nodes));
        planner.map.scrollIntoView();
      },
      build: () => planner.map.place(s.at, s.nodes),
    };
  });
}
