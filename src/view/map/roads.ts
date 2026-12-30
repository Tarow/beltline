import { oreColor } from '../../chart/colors';
import { itemIcon } from '../../core/catalog';
import { NODES } from '../../data/world';
import type { Factory } from '../../planner/PlanNetwork';
import { distance, formatDistance } from '../../map/terrain';
import type { MapFrame } from '../../planner/MapController';
import type { Point } from '../../types';
import type { Link } from './trades';

/** The label of a road needs this much room, in pixels. */
const LABEL_ROOM = 190;

export const linePath = (a: Point, b: Point) =>
  `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;

/** The lines from the nodes in use to their factories. The ones of factory `own` stand out. */
export const buildOreLines = ({ view }: MapFrame, factories: Factory[], own: string | null, faint = 0.5) => {
  const toMap = (p: Point) => ({ x: p.x * view.k, y: p.y * view.k });
  return factories.flatMap(({ id, at, nodes }) =>
    at
      ? nodes.map((i) => ({
          path: linePath(toMap(NODES[i]), toMap(at)),
          color: oreColor(NODES[i].item),
          stroke: id === own ? 2.5 : 2,
          opacity: id === own ? 0.9 : faint,
        }))
      : [],
  );
};

/** The lines between factories that trade parts. The ones of factory `own` stand out. */
export function buildRoads({ view, isClear }: MapFrame, links: Link[], own: string | null) {
  const toMap = (p: Point) => ({ x: p.x * view.k, y: p.y * view.k });
  return links.flatMap(({ from, to, item }) => {
    if (!from.at || !to.at) return [];
    const a = toMap(from.at);
    const b = toMap(to.at);
    // The distance sits halfway, or as near to that as is in sight.
    const labelAt = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]
      .map((q) => ({ x: a.x + (b.x - a.x) * q, y: a.y + (b.y - a.y) * q }))
      .find(isClear);
    const text = formatDistance(distance(from.at, to.at));
    const label = labelAt && distance(a, b) > LABEL_ROOM ? { ...labelAt, icon: itemIcon(item), text } : null;
    return [{ path: linePath(a, b), opacity: from.id === own || to.id === own ? 1 : 0.5, label }];
  });
}
