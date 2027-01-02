import type { Point } from '../../types';
import { itemIcon } from '../../core/catalog';
import type { MapFrame } from '../../planner/MapController';
import type { Planner } from '../../planner/Planner';
import type { Factory } from '../../planner/PlanNetwork';
import { scaled } from '../../planner/viewport';
import type { ViewContext } from '../context';
import { saidOf, visitorsOf } from '../people';
import { progressText } from '../progress';
import type { MapNode } from './nodes';

type Side = 'up' | 'down' | 'right' | 'left';
/** A name next to its pin, in map pixels. */
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Placement {
  side: Side;
  box: Box;
  /** Only the pictures. The name shows on hover and focus. */
  isBare: boolean;
  /** Not even the pictures have room. */
  isDot: boolean;
}
/** Where names were on the last redraw, so that they don't jump from side to side. */
interface Memory {
  sides: Record<string, Side>;
  mine: Placement | null;
  covered: Set<number>;
}
const memories = new WeakMap<Planner, Memory>();
const OUT_OF_SIGHT = 1000;
const GRIP_WIDTH = 26;
const HIDES_PIN = 60;
const HIDES_OWN_NODE = 20;
/** How much better another side has to be before a name moves there. */
const STAYS = 4;

const contains = (b: Box, p: Point, marginX: number, marginY: number) =>
  p.x > b.x - marginX && p.x < b.x + b.width + marginX && p.y > b.y - marginY && p.y < b.y + b.height + marginY;
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

const boxAt = (side: Side, pin: Point, width: number, height: number): Box => {
  const offset = {
    up: [-width / 2, -12 - height],
    down: [-width / 2, 14],
    right: [16, -height / 2],
    left: [-16 - width, -height / 2],
  }[side];
  return { x: pin.x + offset[0], y: pin.y + offset[1], width, height };
};

/**
 * Each name goes on the side of its pin where it hides the least: other pins, suggested places, then nodes in use.
 * Without a free side, only the pictures stay, and without room for those a dot. The most important ones choose first.
 *
 * @param matches the only ones to name, while something is searched for
 */
export function buildPins(
  ctx: ViewContext,
  frame: MapFrame,
  factories: Factory[],
  nodes: MapNode[],
  spots: Point[],
  matches: ReadonlySet<string> | null,
) {
  const { planner, state, width } = ctx;
  const { view, free } = frame;
  const { isDragging } = planner.map;
  const memory = memories.get(planner) ?? { sides: {}, mine: null, covered: new Set() };
  memories.set(planner, memory);
  const covered = isDragging ? memory.covered : new Set<number>();
  const toMap = (p: Point) => scaled(p, view.k);
  const placed = factories.flatMap((f) => (f.at ? [{ factory: f, at: toMap(f.at) }] : []));
  const names: Box[] = [];
  const isNamed = (factory: Factory) => !matches || matches.has(factory.id);

  const place = (factory: Factory, at: Point): Placement => {
    const isMine = factory.id === state.planId;
    if (isMine && isDragging && memory.mine) {
      const { side, box, isBare } = memory.mine;
      return { side, isBare, isDot: false, box: boxAt(side, at, box.width, box.height) };
    }
    const height = isMine ? 46 : 38;
    const own = new Set(factory.nodes);
    const badness = (b: Box) => {
      const x = view.x + b.x;
      const y = view.y + b.y;
      const isInSight =
        x >= free.left - 50 && x + b.width <= width - 8 && y >= free.top - 20 && y + b.height <= free.bottom + 20;
      let sum = isInSight ? 0 : OUT_OF_SIGHT;
      sum +=
        HIDES_PIN * placed.filter((o) => o.factory !== factory && isNamed(o.factory) && contains(b, o.at, 9, 9)).length;
      sum += HIDES_PIN * spots.filter((s) => contains(b, s, 20, 20)).length;
      sum += HIDES_PIN * names.filter((n) => overlaps(b, n)).length;
      nodes.forEach((n) => {
        const isOwn = isMine ? n.isOn : own.has(n.index);
        if (contains(b, n, 15, 17)) sum += isOwn ? HIDES_OWN_NODE : 1;
        else if (contains(b, n, 20, 22)) sum += isOwn ? 0.6 : 0.1;
      });
      return sum;
    };
    const best = (nameWidth: number) =>
      (['up', 'down', 'right', 'left'] as const)
        .map((side) => {
          const box = boxAt(side, at, nameWidth, height);
          return { side, box, cost: badness(box) - (memory.sides[factory.id] === side ? STAYS : 0) };
        })
        .reduce((a, b) => (b.cost < a.cost ? b : a));
    const icons = Math.min(2, factory.products.length) * (isMine ? 32 : 30) + (isMine ? GRIP_WIDTH : 0);
    const named = best(Math.min(isMine ? 200 + GRIP_WIDTH : 200, 26 + icons + factory.name.length * 8.4));
    const bare = named.cost % OUT_OF_SIGHT >= HIDES_OWN_NODE - STAYS ? best(14 + icons) : named;
    const isBare = bare.cost < named.cost;
    const { side, box, cost } = isBare ? bare : named;
    return { side, box, isBare, isDot: !isMine && cost % OUT_OF_SIGHT >= HIDES_PIN - STAYS };
  };

  const importance = placed.map(({ factory }) => ({
    isMine: Number(factory.id === state.planId),
    visitors: visitorsOf(ctx, factory.id).length,
    machines: planner.network.solve(factory).machines,
  }));
  const placements: Placement[] = [];
  placed
    .map((_, i) => i)
    .sort((a, b) => {
      const [one, other] = [importance[a], importance[b]];
      return other.isMine - one.isMine || other.visitors - one.visitors || other.machines - one.machines;
    })
    .forEach((i) => {
      const { factory, at } = placed[i];
      const placement = place(factory, at);
      if (!isNamed(factory)) placement.isDot = true;
      if (!placement.isDot) names.push(placement.box);
      placements[i] = placement;
    });

  const pins = placed.map(({ factory, at }, i) => {
    const isMine = factory.id === state.planId;
    const isTrial = isMine && state.isTrial;
    const placement = placements[i];
    const visitors = visitorsOf(ctx, factory.id);
    const progress = planner.network.progress(factory.id);
    memory.sides[factory.id] = placement.side;
    if (isMine) {
      memory.mine = placement;
      if (!isDragging)
        nodes.filter((n) => n.isOn && contains(placement.box, n, 15, 17)).forEach((n) => covered.add(n.index));
    }
    return {
      id: factory.id,
      ...at,
      name: factory.name,
      icons: factory.products.slice(0, 2).map(itemIcon),
      isMine,
      visitors,
      side: placement.side,
      isBare: placement.isBare,
      isDot: placement.isDot,
      isFaint: !isNamed(factory),
      isTrial,
      isUnfinished: progress.isTracked && progress.done < progress.total,
      label: [
        `${isMine ? '' : 'Select '}${factory.name}`,
        isTrial ? 'on trial' : progressText(planner, factory.id).toLowerCase(),
        factory.isDraft && 'changed',
      ]
        .filter(Boolean)
        .join(', ')
        .concat(saidOf(visitors), isMine ? '. Arrow keys move it.' : ''),
      open: () => {
        if (!isMine) planner.map.openFactory(factory.id);
      },
      reveal: (e: FocusEvent) => planner.map.revealFocused(e, at),
      nudge: (dx: number, dy: number) => {
        if (isMine) planner.map.nudge(dx, dy);
      },
    };
  });
  memory.covered = covered;
  return {
    pins,
    /** Nodes of this factory that its name still hides. They go on top, so they can be selected. */
    covered,
  };
}
