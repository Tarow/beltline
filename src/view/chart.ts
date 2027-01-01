import { beltColor } from '../chart/colors';
import { CARD_HEIGHT, CARD_WIDTH, GAP, type RoutedBelt } from '../chart/layout';
import { isRaw, itemIcon, itemName, POWER } from '../core/catalog';
import { formatAmount } from '../core/format';
import { TINY } from '../core/solver';
import type { ItemId, PlanNode } from '../types';
import {
  lanesText,
  machinesText,
  originText,
  overLimit,
  ownRate,
  shortageText,
  unitOf,
  wasText,
  type ViewContext,
} from './context';
import { readersOf, saidOf } from './people';
import { isBuilt, stepOf } from '../plan/progress';
import { areConnected, type Stage } from './stage';

type CardState = 'held' | 'focused' | 'goal' | 'plain';

/** The flowchart: cards, belts and the amounts on them. */
export function buildChart(ctx: ViewContext, stage: Stage, selectPart: (id: ItemId) => void) {
  const { planner, state, solution, nodes, layout, focus } = ctx;
  const { view, belts } = stage;
  const rateOf = (b: RoutedBelt) => (nodes[b.to].ins[b.from] ?? 0) + (nodes[b.from].by[b.to] ?? 0);
  const strokeOf = (b: RoutedBelt) => Math.max(2, Math.min(5, 1.5 + Math.sqrt(rateOf(b)) / 8));
  const carried = (b: RoutedBelt) => (b.extra ? b.to : b.from);
  const highlighted = belts.filter((b) => focus && (b.from === focus || b.to === focus));

  return {
    ref: planner.stage.ref,
    height: stage.height,
    view,
    isMoving: state.moving,
    // Without a size, the first view is only a guess, so it doesn't glide from there.
    glides: !state.moving && state.width > 0,
    width: layout.width,
    contentHeight: Math.ceil(layout.height),
    isDimmed: !!focus,
    // All belts of one part together, so that they merge where they share a route.
    nets: solution.order
      .map((id) => ({
        id,
        color: beltColor(id),
        belts: belts.filter((b) => b.from === id && !b.extra).map((b) => ({ path: b.path, stroke: strokeOf(b) })),
      }))
      .filter((n) => n.belts.length),
    byproducts: belts
      .filter((b) => b.extra)
      .map((b) => ({ path: b.path, color: beltColor(b.to), stroke: strokeOf(b) })),
    highlighted: highlighted.map((b) => ({ path: b.path, color: beltColor(carried(b)), stroke: strokeOf(b) + 1 })),
    labels: buildLabels(ctx, stage, rateOf, highlighted),
    cards: solution.order.map((id) => buildCard(ctx, stage, id, selectPart)),
    clearHover: () => {
      if (!planner.state.drag) planner.setState({ hover: null });
    },
    zoomText: `${Math.round(view.k * 100)}%`,
    zoomIn: () => planner.stage.zoom(1.2),
    zoomOut: () => planner.stage.zoom(1 / 1.2),
    fit: () => planner.setState({ view: 'fit' }),
    tidy: solution.order.some(stage.isMoved) ? () => planner.change({ pos: {}, view: null }) : null,
  };
}

interface BeltLabel {
  x: number;
  y: number;
  /** Items a minute. Only shown for the part in focus. */
  amount: string;
  /** How many belts it takes, if one isn't enough. */
  lanes: string;
}

function buildLabels(ctx: ViewContext, stage: Stage, rateOf: (b: RoutedBelt) => number, highlighted: RoutedBelt[]) {
  const { solution, focus } = ctx;
  const lanesOf = (b: RoutedBelt) => lanesText(ctx, b.extra ? b.to : b.from, rateOf(b));
  const onBelts = (focus ? highlighted : stage.belts.filter(lanesOf)).map((b): BeltLabel => ({
    ...b.label,
    amount: focus ? formatAmount(rateOf(b)) : '',
    lanes: lanesOf(b),
  }));
  // One belt leaves a card before it branches, so together the branches can be too much even when each is fine.
  const beforeBranches = (focus ? [focus] : solution.order).flatMap((id): BeltLabel[] => {
    const branches = stage.belts.filter((b) => b.from === id && !b.extra);
    if (branches.length < 2) return [];
    const total = branches.reduce((sum, b) => sum + rateOf(b), 0);
    const lanes = lanesText(ctx, id, total);
    if (!lanes || (!focus && branches.some(lanesOf))) return [];
    const { x, y } = stage.cards[id];
    return [{ x: x + CARD_WIDTH + GAP / 2 - 4, y, amount: '', lanes }];
  });
  return spreadOut([...onBelts, ...beforeBranches]);
}

/** Moves a label down when it would sit on another one. */
function spreadOut(labels: BeltLabel[]) {
  const placed: (BeltLabel & { height: number })[] = [];
  labels
    .slice()
    .sort((a, b) => a.y - b.y)
    .forEach((l) => {
      const height = l.amount && l.lanes ? 34 : 18;
      let y = l.y;
      for (let i = 0; i < 20; i++) {
        const under = placed.find((o) => Math.abs(o.x - l.x) < 50 && Math.abs(o.y - y) < (o.height + height) / 2);
        if (!under) break;
        y = under.y + (under.height + height) / 2 + 1;
      }
      placed.push({ ...l, y, height });
    });
  return placed;
}

/** What its card says of a part: what is made here or comes in, or else what there is as a by-product. */
const shownRate = (node: PlanNode) => (ownRate(node) > TINY ? ownRate(node) : node.want + node.spare);

function buildCard(ctx: ViewContext, stage: Stage, id: ItemId, selectPart: (id: ItemId) => void) {
  const { planner, state, nodes, open, focus, supplies } = ctx;
  const node = nodes[id];
  const { made } = node;
  const own = ownRate(node);
  const isMainSource = own > TINY;
  const isLeftover = !isMainSource && node.want < TINY;
  const rate = formatAmount(shownRate(node));
  const was = wasText(ctx, rate, ({ solution: { nodes: kept } }) =>
    kept[id] ? formatAmount(shownRate(kept[id])) : '0',
  );
  const shortage = shortageText(ctx, id);
  const readers = readersOf(ctx, id);
  const supply = supplies[id];

  const describe = () => {
    if (made) return machinesText(made);
    if (isLeftover) return 'Left over';
    if (!isMainSource) return 'By-product';
    if (shortage) return shortage;
    // That ore comes from miners goes without saying.
    return isRaw(id) && !node.brought ? '' : originText(ctx, id);
  };
  const cardState = (): CardState => {
    if (state.drag === id) return 'held';
    if (id === focus) return 'focused';
    return node.goal ? 'goal' : 'plain';
  };
  const step = stepOf(node);
  const isDone = !!step && isBuilt(state.built, step);
  const lanes = Object.keys(node.ins)
    .map((k) => ({ k, text: lanesText(ctx, k, node.ins[k]) }))
    .filter((l) => l.text)
    .map((l) => `needs ${l.text} of ${itemName(l.k)}`);

  return {
    id,
    readers,
    name: itemName(id),
    icon: itemIcon(id),
    /** Long names need three lines, so their picture is smaller. */
    isCramped: lineCount(itemName(id)) > 2,
    x: stage.cards[id].x,
    y: stage.cards[id].y - CARD_HEIGHT / 2,
    rate,
    unit: id === POWER ? 'MW' : '/min',
    was,
    note: describe(),
    isWarning: isLeftover || !!overLimit(ctx, id) || !!supply?.short,
    label: [
      itemName(id),
      `${rate} ${unitOf(id)}`,
      was && `was ${was}`,
      made && machinesText(made),
      ...lanes,
      shortage,
      isLeftover && 'left over',
      isDone && 'built',
    ]
      .filter(Boolean)
      .join(', ')
      .concat(saidOf(readers)),
    isOpen: open === id,
    state: cardState(),
    isLeftover,
    isFaded: !!focus && !areConnected(stage.belts, focus, id),
    isBuilt: isDone,
    select: () => selectPart(id),
    enter: () => {
      if (!planner.state.moving && !planner.state.drag) planner.setState({ hover: id });
    },
    nudge: (dx: number, dy: number) => planner.stage.nudge(id, dx, dy),
    /** For when the keyboard reaches it. */
    reveal: () => {
      const revealed = stage.reveal(id, stage.freeRight - 20);
      planner.setState({ hover: id, ...(revealed ? { view: revealed } : {}) });
    },
  };
}

/** Roughly how many lines a name takes on a card. Narrow letters count half. */
function lineCount(name: string) {
  const lines: string[] = [];
  const lengthOf = (text: string) => text.length - (text.match(/[ijlrtI]/g) ?? []).length / 2;
  name.split(' ').forEach((word) => {
    const last = lines.at(-1);
    if (last && lengthOf(`${last} ${word}`) <= 13) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  });
  return lines.length;
}
