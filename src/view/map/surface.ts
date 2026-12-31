import type { Point } from '../../types';
import { oreColor } from '../../chart/colors';
import { NODES } from '../../data/world';
import { ITEMS_ON_MAP, nodeOutput } from '../../map/siting';
import { scaled } from '../../planner/viewport';
import type { ViewContext } from '../context';
import { buildPointers } from '../people';
import { buildNodes, buildTip, selectNode } from './nodes';
import { buildPins } from './pins';
import { buildOreLines, buildRoads, linePath } from './roads';
import type { Scene } from './scene';
import { buildSpots } from './spots';

/** With more nodes than this, their lines are drawn thinner. */
const MANY_NODES = 40;
const SCALES = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10];

/** The bar that shows how long a distance is. */
const scaleFor = (k: number, narrow: boolean) => {
  const metres = SCALES.find((m) => m * k <= (narrow ? 66 : 112)) ?? 10;
  return { text: metres < 1000 ? `${metres} m` : `${metres / 1000} km`, width: metres * k };
};

/** The map itself: terrain, nodes, factories and the lines between them. */
export function buildSurface(ctx: ViewContext, scene: Scene) {
  const { planner, state, others, nodeUse, width, narrow, dark } = ctx;
  const { frame, factories, links, trades, suggestions, found } = scene;
  const { site, spot, miner, minerSpeed, newAt } = state;
  const { view, mode, ore } = frame;
  const preview = spot === null ? null : (suggestions[spot] ?? null);
  planner.map.paint(view, width, frame.height, dark);
  const toMap = (p: Point) => scaled(p, view.k);

  // With nothing selected, no node is more useful than another.
  const wanted = mode === 'overview' && state.allOres ? new Set(ITEMS_ON_MAP) : new Set(nodeUse.needs.map((n) => n.id));
  const chosen = new Set(mode === 'looking' ? preview?.nodes : state.nodes);
  const nodes = buildNodes(ctx, frame, { chosen, wanted, highlighted: ore, isPreview: !!preview });
  const matches = found && new Set(found.map((f) => f.factory.id));
  const { pins, covered } = buildPins(
    ctx,
    frame,
    factories,
    nodes,
    suggestions.map((s) => toMap(s.at)),
    matches,
  );

  const linesTo = (at: Point, indexes: number[], opacity: number) =>
    indexes
      .filter((i) => wanted.has(NODES[i].item))
      .map((i) => {
        const node = NODES[i];
        const isMany = indexes.length > MANY_NODES;
        return {
          path: linePath(toMap(node), toMap(at)),
          color: oreColor(node.item),
          stroke: isMany ? 1.2 : 1.5 + Math.min(6, nodeOutput(node, miner, minerSpeed) / 160),
          opacity: ore && node.item !== ore ? 0.08 : isMany ? 0.3 : opacity,
        };
      });
  const ownLines = () => {
    if (preview) return linesTo(preview.at, preview.nodes, 0.6);
    return mode === 'factory' ? linesTo(site!, state.nodes, 0.9) : [];
  };

  return {
    ref: planner.map.ref,
    canvasRef: planner.map.canvasRef,
    height: frame.height,
    view,
    cursor: state.mapBusy ? 'grabbing' : mode === 'looking' ? 'crosshair' : 'grab',
    nodes: nodes.map((n) => ({ ...n, isCovered: covered.has(n.index) })),
    selectNode: (index: number) => selectNode(ctx, index, mode),
    showTip: (index: number) => planner.map.showTip(index),
    hideTip: () => planner.setState({ tip: null }),
    reveal: (e: FocusEvent, at: Point) => planner.map.revealFocused(e, at),
    tip: buildTip(ctx, frame),
    lines: [
      // As faint as the nodes, which this plan can't use.
      ...buildOreLines(frame, others, ore ? 0.08 : 0.3),
      ...ownLines(),
    ],
    roads: buildRoads(ctx, frame, links, matches),
    pointers: buildPointers(planner, view.k),
    pins,
    spots: buildSpots(ctx, frame, suggestions, others, trades),
    /** Where a new factory can go. */
    offer: newAt && {
      ...toMap(newAt),
      start: () => {
        planner.openDialog('picker');
        planner.setState({ picking: 'new' });
      },
    },
    zoomIn: () => planner.map.zoom(1.5),
    zoomOut: () => planner.map.zoom(1 / 1.5),
    showWorld: () => planner.map.showWorld(),
    showHome: site ? () => planner.map.showHome() : null,
    scale: scaleFor(view.k, narrow),
  };
}
