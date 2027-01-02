import type { Point } from '../../types';
import { countOf } from '../../core/format';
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
  const { site, miner, minerSpeed, newAt } = state;
  const { view, mode, ore } = frame;
  planner.map.terrain.paint(view, width, frame.height, dark);
  const toMap = (p: Point) => scaled(p, view.k);

  // With nothing selected, no node is more useful than another.
  const wanted = mode === 'overview' && state.allOres ? new Set(ITEMS_ON_MAP) : new Set(nodeUse.needs.map((n) => n.id));
  const chosen = new Set(mode === 'overview' ? state.picked : state.nodes);
  const nodes = buildNodes(ctx, frame, { chosen, wanted, highlighted: ore });
  const picked = mode === 'overview' ? state.picked.length : 0;
  const matches = found && new Set(found.map((f) => f.factory.id));
  const spots = buildSpots(ctx, frame, suggestions, others, trades);
  const { pins, covered } = buildPins(
    ctx,
    frame,
    factories,
    nodes,
    spots.filter((s) => s.isOnMap),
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

  return {
    ref: planner.map.ref,
    canvasRef: planner.map.terrain.ref,
    height: frame.height,
    view,
    cursor: state.mapBusy ? 'grabbing' : mode === 'trial' ? 'crosshair' : 'grab',
    nodes: nodes.map((n) => ({ ...n, isCovered: covered.has(n.index) })),
    selectNode: (index: number) => selectNode(ctx, index, mode),
    showTip: (index: number) => planner.map.showTip(index),
    hideTip: () => planner.setState({ tip: null }),
    reveal: (e: FocusEvent, at: Point) => planner.map.revealFocused(e, at),
    tip: buildTip(ctx, frame),
    lines: [
      // As faint as the nodes, which this plan can't use.
      ...buildOreLines(frame, others, ore ? 0.08 : 0.3),
      ...(site ? linesTo(site, state.nodes, mode === 'trial' ? 0.6 : 0.9) : []),
    ],
    roads: buildRoads(ctx, frame, links, matches),
    pointers: buildPointers(planner, view.k),
    pins,
    spots,
    /** Makes the place that is tried out final. */
    settle: mode === 'trial' && site ? () => planner.map.settle() : null,
    /** Where a new factory can go. Its button isn't there when nodes are selected, because it would cover the next one. */
    offer: newAt && {
      ...toMap(newAt),
      fromNodes: picked ? `New factory from ${countOf(picked, 'node')}` : '',
      start: () => {
        planner.openDialog('picker');
        planner.setState({ picking: 'new' });
      },
    },
    zoomIn: () => planner.map.zoom(1.5),
    zoomOut: () => planner.map.zoom(1 / 1.5),
    allOres: {
      isOn: state.allOres,
      toggle: () => planner.setState({ allOres: !state.allOres }),
    },
    showWorld: () => planner.map.showWorld(),
    showHome: site ? () => planner.map.showHome() : null,
    scale: scaleFor(view.k, narrow),
  };
}
