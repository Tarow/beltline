import { oreColor } from '../../chart/colors';
import { itemIcon, itemName } from '../../core/catalog';
import { formatAmount, joinNames } from '../../core/format';
import { NODES } from '../../data/world';
import type { Factory } from '../../planner/PlanNetwork';
import { distance } from '../../map/terrain';
import type { MapFrame } from '../../planner/MapController';
import { scaled } from '../../planner/viewport';
import type { Point } from '../../types';
import type { ViewContext } from '../context';
import type { Link } from './trades';

/** The label of a road needs this much room, in pixels. */
const LABEL_ROOM = 150;
/** How far apart the two roads of factories that supply each other are. */
const LANE = 14;
/** The arrow ends in front of the pin. */
const PIN_ROOM = 14;
const ARROW = 11;

export const linePath = (a: Point, b: Point) =>
  `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;

/** The lines from nodes to the other factories that use them. */
export const buildOreLines = ({ view }: MapFrame, factories: Factory[], opacity: number) => {
  const toMap = (p: Point) => scaled(p, view.k);
  return factories.flatMap(({ at, nodes }) =>
    at
      ? nodes.map((i) => ({
          path: linePath(toMap(NODES[i]), toMap(at)),
          color: oreColor(NODES[i].item),
          stroke: 2,
          isUnneeded: false,
          opacity,
        }))
      : [],
  );
};

/** One line for everything that a factory sends to another. The ones of the selected factory stand out. */
export function buildRoads(
  { planner, state }: ViewContext,
  { view, mode, isClear }: MapFrame,
  links: Link[],
  matches: ReadonlySet<string> | null,
) {
  const toMap = (p: Point) => scaled(p, view.k);
  const pairs = new Map<string, Link[]>();
  links.forEach((link) => {
    const pair = `${link.from.id} ${link.to.id}`;
    if (link.from.at && link.to.at) pairs.set(pair, [...(pairs.get(pair) ?? []), link]);
  });
  return [...pairs].flatMap(([id, parts]) => {
    const [{ from, to }] = parts;
    const [start, end] = [toMap(from.at!), toMap(to.at!)];
    const length = distance(start, end);
    if (length < 2 * PIN_ROOM + ARROW) return [];
    const along = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
    const isTwoWay = pairs.has(`${to.id} ${from.id}`);
    /** A place on the way, in pixels from the start, and to the side of the line. */
    const at = (way: number, side = 0) => {
      const aside = side + (isTwoWay ? LANE / 2 : 0);
      return { x: start.x + along.x * way - along.y * aside, y: start.y + along.y * way + along.x * aside };
    };
    const tip = length - PIN_ROOM;
    const [left, right] = [at(tip - ARROW, ARROW * 0.6), at(tip - ARROW, -ARROW * 0.6)];

    const [largest, ...more] = parts.toSorted((a, b) => b.rate - a.rate);
    const short = parts.filter((p) => p.short);
    // The label sits halfway, or as near to that as is in sight.
    const labelAt = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].map((q) => at(length * q)).find(isClear);
    const isOwn = mode !== 'overview' && (from.id === state.planId || to.id === state.planId);
    const describe = (p: Link) => `${formatAmount(p.rate)} ${itemName(p.item)}`;
    const say = (unit: string) =>
      `${joinNames([largest, ...more].map(describe))} ${unit} from ${from.name} to ${to.name}${
        short.length ? `, ${joinNames(short.map((p) => `${formatAmount(p.short)} ${itemName(p.item)}`))} short` : ''
      }`;
    return {
      id,
      path: linePath(at(0), at(tip - ARROW)),
      arrow: `${linePath(left, at(tip))}L${right.x.toFixed(1)} ${right.y.toFixed(1)}Z`,
      isShort: !!short.length,
      isFaint: matches ? !matches.has(from.id) && !matches.has(to.id) : mode !== 'overview' && !isOwn,
      label: labelAt &&
        length > LABEL_ROOM && {
          ...labelAt,
          icon: itemIcon(largest.item),
          text: `${formatAmount(largest.rate)}/min${more.length ? ` +${more.length}` : ''}`,
        },
      about: say('a minute'),
      tip: say('/min'),
      open: () => void planner.map.openFactory(to.id),
    };
  });
}
