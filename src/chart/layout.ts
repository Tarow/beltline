import type { ItemId, PlanNode, Point } from '../types';

export const CARD_WIDTH = 144;
export const CARD_HEIGHT = 124;
/** Space between two columns of cards. */
export const GAP = 72;
/** Dragged cards snap to this. */
export const GRID = 12;
const COLUMN = CARD_WIDTH + GAP;
/** Height kept free where a long belt passes through a column. */
const LANE_HEIGHT = 8;

interface Edge {
  from: ItemId;
  to: ItemId;
  /** Carries a by-product. */
  extra: boolean;
  /** Travels back to an earlier step. */
  back: boolean;
}
/** A belt with its tidy route. `dy` is how far from the middle of the card it arrives. */
export interface Belt extends Edge {
  path: string;
  dy: number;
}
interface Slot {
  column: number;
  height: number;
  x: number;
  /** The middle of the card. */
  y: number;
}
export interface ChartLayout {
  slots: Record<string, Slot>;
  belts: Belt[];
  /** The column each card is in, from left to right. */
  column: Record<ItemId, number>;
  width: number;
  height: number;
}

/** Links between slots: `into` and `outOf` list the neighbours on either side. */
interface Links {
  list: [string, string][];
  into: Record<string, string[]>;
  outOf: Record<string, string[]>;
}

const laneKey = (id: ItemId, column: number) => `${id}:${column}`;
const unique = <T>(list: T[]) => [...new Set(list)];

/** What connects to what. By-products that travel back to an earlier step are kept out of `next`, so it never loops. */
function connect(order: ItemId[], nodes: Record<ItemId, PlanNode>) {
  const edges: Edge[] = [];
  const next: Record<ItemId, ItemId[]> = Object.fromEntries(order.map((id) => [id, []]));
  const reaches = (from: ItemId, to: ItemId) => {
    const seen = new Set<ItemId>();
    const stack = [from];
    while (stack.length) {
      const id = stack.pop()!;
      if (id === to) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      stack.push(...next[id]);
    }
    return false;
  };
  const link = (from: ItemId, to: ItemId, extra: boolean) => {
    const back = reaches(to, from);
    if (!back) next[from].push(to);
    edges.push({ from, to, extra, back });
  };
  order.forEach((id) =>
    Object.keys(nodes[id].ins)
      .filter((k) => nodes[k])
      .forEach((k) => link(k, id, false)),
  );
  order.forEach((id) => nodes[id].from.forEach((maker) => link(maker.id, id, true)));
  order.forEach((id) => (next[id] = unique(next[id])));
  return { edges, next };
}

/** Each card goes close to where it is used, so belts stay short. Leftovers go right after the step that gives them. */
function assignColumns(order: ItemId[], nodes: Record<ItemId, PlanNode>, next: Record<ItemId, ItemId[]>) {
  const leftover = new Set(order.filter((id) => !nodes[id].goal && !next[id].length && nodes[id].from.length));
  const depth: Record<ItemId, number> = {};
  const depthOf = (id: ItemId): number =>
    (depth[id] ??= 1 + Math.max(-1, ...next[id].filter((k) => !leftover.has(k)).map(depthOf)));
  const main = order.filter((id) => !leftover.has(id));
  const deepest = Math.max(...main.map(depthOf));
  const column: Record<ItemId, number> = {};
  main.forEach((id) => (column[id] = deepest - depth[id]));
  leftover.forEach((id) => (column[id] = 1 + Math.max(...nodes[id].from.map((maker) => column[maker.id]))));
  return column;
}

/**
 * Fills the columns with cards and with lanes for belts that pass through. A part used in several places leaves on one
 * belt that branches on the way.
 */
function fillColumns(order: ItemId[], next: Record<ItemId, ItemId[]>, column: Record<ItemId, number>) {
  const slots: Record<string, Slot> = {};
  const count = Math.max(...order.map((id) => column[id])) + 1;
  const columns: string[][] = Array.from({ length: count }, () => []);
  const list: [string, string][] = [];
  const add = (key: string, c: number, height: number) => {
    slots[key] = { column: c, height, x: c * COLUMN, y: 0 };
    columns[c].push(key);
  };
  order.forEach((id) => add(id, column[id], CARD_HEIGHT));
  order.forEach((id) => {
    if (!next[id].length) return;
    const furthest = Math.max(...next[id].map((k) => column[k]));
    let previous = id;
    for (let c = column[id] + 1; c <= furthest; c++) {
      next[id].filter((k) => column[k] === c).forEach((k) => list.push([previous, k]));
      if (c === furthest) break;
      const lane = laneKey(id, c);
      add(lane, c, LANE_HEIGHT);
      list.push([previous, lane]);
      previous = lane;
    }
  });
  const into: Record<string, string[]> = {};
  const outOf: Record<string, string[]> = {};
  Object.keys(slots).forEach((k) => {
    into[k] = [];
    outOf[k] = [];
  });
  list.forEach(([a, b]) => {
    outOf[a].push(b);
    into[b].push(a);
  });
  return { slots, columns, links: { list, into, outOf } };
}

/** Orders the cards in each column so that as few belts as possible cross. */
function untangle(columns: string[][], slots: Record<string, Slot>, { list, into, outOf }: Links) {
  const index: Record<string, number> = {};
  const reindex = (column: string[]) => column.forEach((k, i) => (index[k] = i));
  const betweenColumns: [string, string][][] = columns.map(() => []);
  list.forEach((link) => betweenColumns[slots[link[0]].column].push(link));
  const countCrossings = (order: string[][]) => {
    order.forEach(reindex);
    let crossings = 0;
    betweenColumns.forEach((links) =>
      links.forEach(([a, b], i) => {
        for (let j = i + 1; j < links.length; j++)
          if ((index[a] - index[links[j][0]]) * (index[b] - index[links[j][1]]) < 0) crossings++;
      }),
    );
    return crossings;
  };

  let current = columns.map((c) => c.slice());
  let fewest = countCrossings(current);
  let best = current.map((c) => c.slice());
  // Sweeps back and forth, moving each card to the average height of what it connects to.
  for (let sweep = 0; sweep < 24 && fewest; sweep++) {
    const forward = sweep % 2 === 0;
    const neighbours = forward ? into : outOf;
    const height: Record<string, number> = {};
    const measure = (column: string[]) => column.forEach((k, i) => (height[k] = (i + 0.5) / column.length));
    current.forEach(measure);
    current = current.map((c) => c.slice());
    (forward ? current : current.slice().reverse()).forEach((column) => {
      const score: Record<string, number> = {};
      column.forEach((k) => {
        const near = neighbours[k];
        score[k] = near.length ? near.reduce((sum, n) => sum + height[n], 0) / near.length : height[k];
      });
      column.sort((a, b) => score[a] - score[b]);
      measure(column);
    });
    const crossings = countCrossings(current);
    if (crossings < fewest) {
      fewest = crossings;
      best = current.map((c) => c.slice());
    }
  }

  // Then swaps neighbours wherever that takes away more crossings than it adds.
  best.forEach(reindex);
  const gain = (a: string, b: string) =>
    [into, outOf].reduce(
      (sum, near) => near[a].reduce((s, x) => near[b].reduce((t, y) => t + Math.sign(index[x] - index[y]), s), sum),
      0,
    );
  for (let swapped = true, round = 0; swapped && round < 12; round++) {
    swapped = false;
    best.forEach((column) => {
      for (let i = 0; i + 1 < column.length; i++) {
        if (gain(column[i], column[i + 1]) <= 0) continue;
        [column[i], column[i + 1]] = [column[i + 1], column[i]];
        reindex(column);
        swapped = true;
      }
    });
  }
  return best;
}

/** Sets the heights: each card as close as possible to what it connects to, without changing the order or overlapping. */
function setHeights(columns: string[][], slots: Record<string, Slot>, { into, outOf }: Links) {
  const isLane = (k: string) => slots[k].height === LANE_HEIGHT;
  const spacing = (a: string, b: string) =>
    (slots[a].height + slots[b].height) / 2 + (isLane(a) && isLane(b) ? 18 : 32);
  // Least squares: cards that would overlap are joined into blocks, which move to the average of what their cards want.
  const place = (column: string[], wanted: (k: string) => number) => {
    const offset = [0];
    for (let i = 1; i < column.length; i++) offset[i] = offset[i - 1] + spacing(column[i - 1], column[i]);
    const blocks: { sum: number; size: number }[] = [];
    column.forEach((k, i) => {
      let block = { sum: wanted(k) - offset[i], size: 1 };
      for (
        let above;
        (above = blocks[blocks.length - 1]) && above.sum / above.size > block.sum / block.size;
        blocks.pop()
      )
        block = { sum: above.sum + block.sum, size: above.size + block.size };
      blocks.push(block);
    });
    let i = 0;
    blocks.forEach(({ sum, size }) => {
      for (const end = i + size; i < end; i++) slots[column[i]].y = sum / size + offset[i];
    });
  };
  columns.forEach((column) => place(column, () => 0));
  for (let round = 0; round < 40; round++)
    (round % 2 ? columns : columns.slice().reverse()).forEach((column) => {
      const wanted: Record<string, number> = {};
      column.forEach((k) => {
        let sum = 0;
        let weight = 0;
        [...into[k], ...outOf[k]].forEach((other) => {
          // Long belts are kept straight first.
          const w = isLane(k) && isLane(other) ? 4 : 1;
          sum += slots[other].y * w;
          weight += w;
        });
        wanted[k] = weight ? sum / weight : slots[k].y;
      });
      place(column, (k) => wanted[k]);
    });
  const all = Object.values(slots);
  const top = Math.min(...all.map((s) => s.y - s.height / 2));
  const bottom = Math.max(...all.map((s) => s.y + s.height / 2));
  all.forEach((s) => (s.y = Math.round(s.y - top)));
  return bottom - top;
}

/** How far from the middle of a card each of its incoming belts arrives, so they don't end on top of each other. */
function arrivalOffsets(order: ItemId[], slots: Record<string, Slot>, into: Links['into']) {
  const offsets: Record<string, number> = {};
  order.forEach((id) => {
    const from = into[id].slice().sort((a, b) => slots[a].y - slots[b].y);
    const step = Math.min(24, (CARD_HEIGHT - 24) / from.length);
    from.forEach((k, i) => (offsets[`${k}>${id}`] = (i - (from.length - 1) / 2) * step));
  });
  return offsets;
}

/** Left-to-right flowchart. Long belts pass between the cards, and by-products that travel back get a return belt. */
export function layoutChart(order: ItemId[], nodes: Record<ItemId, PlanNode>): ChartLayout {
  const { edges, next } = connect(order, nodes);
  const column = assignColumns(order, nodes, next);
  const { slots, columns, links } = fillColumns(order, next, column);
  const height = setHeights(untangle(columns, slots, links), slots, links);
  const offsets = arrivalOffsets(order, slots, links.into);

  const trace = (edge: Edge): Belt => {
    if (edge.back) return { ...edge, path: '', dy: 0 };
    let x = slots[edge.from].x + CARD_WIDTH;
    let y = slots[edge.from].y;
    let path = `M${x} ${y}`;
    let previous = edge.from;
    let dy = 0;
    for (let c = column[edge.from] + 1; c <= column[edge.to]; c++) {
      const isEnd = c === column[edge.to];
      const key = isEnd ? edge.to : laneKey(edge.from, c);
      if (isEnd) dy = offsets[`${previous}>${edge.to}`];
      const x2 = slots[key].x;
      const y2 = slots[key].y + dy;
      const middle = (x + x2) / 2;
      path += `C${middle} ${y} ${middle} ${y2} ${x2} ${y2}`;
      if (!isEnd) path += `H${x2 + CARD_WIDTH}`;
      x = x2 + CARD_WIDTH;
      y = y2;
      previous = key;
    }
    return { ...edge, path, dy };
  };
  const isFirst = (e: Edge, i: number) => edges.findIndex((x) => x.from === e.from && x.to === e.to) === i;
  return { slots, belts: edges.filter(isFirst).map(trace), column, width: columns.length * COLUMN - GAP, height };
}

export interface RoutedBelt extends Belt {
  /** Where its label goes. */
  label: Point;
}

/**
 * The belts as drawn. A card that was moved by hand gets direct belts, the rest keep their tidy route.
 *
 * @param at where each card is now: its left edge and its middle
 */
export function routeBelts(belts: Belt[], at: (id: ItemId) => Point, isMoved: (id: ItemId) => boolean): RoutedBelt[] {
  const returnsTo: Record<ItemId, number> = {};
  return belts.map((belt) => {
    const a = at(belt.from);
    const b = at(belt.to);
    if (belt.back) {
      const nth = (returnsTo[belt.to] = (returnsTo[belt.to] ?? -1) + 1);
      const x1 = a.x + CARD_WIDTH / 2;
      const x2 = b.x + CARD_WIDTH / 2;
      const y1 = a.y + CARD_HEIGHT / 2;
      const y2 = b.y + CARD_HEIGHT / 2;
      const dip = 70 + Math.min(60, Math.abs(x1 - x2) / 12);
      const path = `M${x1} ${y1}C${x1} ${y1 + dip} ${x2} ${y2 + dip} ${x2} ${y2}`;
      return { ...belt, path, label: { x: x2, y: y2 + 14 + nth * 22 } };
    }
    const x2 = b.x;
    const y2 = b.y + belt.dy;
    const label = { x: x2 - GAP / 2, y: y2 };
    if (!isMoved(belt.from) && !isMoved(belt.to)) return { ...belt, label };
    const x1 = a.x + CARD_WIDTH;
    const y1 = a.y;
    const bend = x2 > x1 + 30 ? (x2 - x1) / 2 : 40 + Math.min(120, Math.abs(x2 - x1) / 3);
    return { ...belt, label, path: `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}` };
  });
}
