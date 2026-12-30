import type { Point } from '../../types';
import { oreColor } from '../../chart/colors';
import { NODES } from '../../data/world';
import { freeAt } from '../../map/siting';
import type { ViewContext } from '../context';
import { buildStanding, describeSave } from '../game';
import { buildRailway } from '../game/railway';
import { buildPointers, whereDragged } from '../people';
import { frameMap } from './frame';
import { buildNodes, buildTip, selectNode } from './nodes';
import { buildMapPanel } from './panel';
import { buildPins } from './pins';
import { buildOreLines, buildRoads, linePath } from './roads';
import { buildSpots, findSpots } from './spots';
import { findLinks, tradesOf } from './trades';

/** With more nodes than this, their lines are drawn thinner. */
const MANY_NODES = 40;
const SCALES = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10];

/** The bar that shows how long a distance is. */
const scaleFor = (k: number, narrow: boolean) => {
  const metres = SCALES.find((m) => m * k <= (narrow ? 66 : 112)) ?? 10;
  return { text: metres < 1000 ? `${metres} m` : `${metres / 1000} km`, width: metres * k };
};

/** Everything on the map tab. */
export function buildMap(ctx: ViewContext) {
  const { planner, state, others, nodeUse, width, narrow, dark } = ctx;
  const { site, spot, miner, minerSpeed, finding } = state;
  const { needs, claims } = nodeUse;
  // Looking for a place, either for the first time or while the old place stays put.
  const looking = !site || finding;
  const here = planner.network.current();
  const all = [here, ...others];
  // A plan that has been built stands there already, so one pin is enough.
  const twin = planner.network.builtAs(here);
  const shown = all.filter((f) => f === here || (f !== twin && !planner.network.builtAs(f)));
  const around = shown.slice(1);
  // One's own drag counts, and not where someone else has it.
  const factories = planner.map.isDragging ? [here, ...whereDragged(planner, around)] : whereDragged(planner, shown);
  const links = findLinks(ctx, factories);
  const trades = tradesOf(findLinks(ctx, all), here.id);

  const suggestions = looking ? findSpots(ctx, { needs, claims, miner, minerSpeed, current: site, trades }) : [];
  const preview = spot === null ? null : (suggestions[spot] ?? null);

  const wanted = new Set(needs.map((n) => n.id));
  const ore = state.ore && wanted.has(state.ore) ? state.ore : null;
  const frame = { ...frameMap(ctx, looking, looking ? null : [site, ...state.nodes.map((i) => NODES[i])]), ore };
  planner.map.frame = frame;
  const { view } = frame;
  planner.map.paint(view, width, frame.height, dark);
  const toMap = (p: Point) => ({ x: p.x * view.k, y: p.y * view.k });

  const chosen = new Set(looking ? preview?.nodes : state.nodes);
  const nodes = buildNodes(ctx, frame, { chosen, wanted, highlighted: ore, isPreview: !!preview });
  const { pins, covered } = buildPins(
    ctx,
    frame,
    factories,
    nodes,
    suggestions.map((s) => toMap(s.at)),
    {
      id: here.id,
      isFaint: finding,
      hint: 'this factory. Arrow keys move it.',
      open: (id) => planner.map.openFactory(id),
    },
  );

  const linesTo = (at: Point, indexes: number[], opacity: number) =>
    indexes
      .filter((i) => wanted.has(NODES[i].item) && freeAt(NODES[i], claims, miner, minerSpeed) > 0)
      .map((i) => {
        const node = NODES[i];
        const isMany = indexes.length > MANY_NODES;
        return {
          path: linePath(toMap(node), toMap(at)),
          color: oreColor(node.item),
          stroke: isMany ? 1.2 : 1.5 + Math.min(6, freeAt(node, claims, miner, minerSpeed) / 160),
          opacity: ore && node.item !== ore ? 0.08 : isMany ? 0.3 : opacity,
        };
      });
  const roads = buildRoads(frame, links, here.id);

  const spots = buildSpots(ctx, frame, suggestions, { others: around, trades, build: (s) => planner.map.place(s.at) });

  const selected = state.selected && planner.network.find(state.selected);

  return {
    ref: planner.map.ref,
    canvasRef: planner.map.canvasRef,
    height: frame.height,
    view,
    cursor: state.mapBusy ? 'grabbing' : looking ? 'crosshair' : 'grab',
    nodes: nodes.map((n) => ({ ...n, isCovered: covered.has(n.index) })),
    selectNode: (index: number) => selectNode(ctx, index, looking),
    showTip: (index: number) => planner.map.showTip(index),
    hideTip: () => planner.setState({ tip: null }),
    reveal: (e: FocusEvent, at: Point) => planner.map.revealFocused(e, at),
    tip: buildTip(ctx, frame),
    lines: [
      // As faint as the nodes, which this plan can't use.
      ...buildOreLines(frame, around, state.selected, ore ? 0.08 : 0.3),
      ...(looking || !site
        ? preview
          ? linesTo(preview.at, preview.nodes, 0.6)
          : []
        : linesTo(site, state.nodes, 0.9)),
    ],
    roads,
    railway:
      state.game &&
      buildRailway(
        state.game,
        frame,
        factories.flatMap((f) => f.at ?? []),
      ),
    pointers: buildPointers(planner, view.k),
    pins,
    spots,
    panel: buildMapPanel(ctx, frame, suggestions, trades),
    /** A factory from the save. It takes the place of the panel. */
    standing: selected ? buildStanding(ctx, selected) : null,
    save: state.shared
      ? null
      : {
          known: describeSave(ctx),
          upload: () => planner.saveImport.ask(),
          showParts: () => planner.openDialog('parts'),
        },
    zoomIn: () => planner.map.zoom(1.5),
    zoomOut: () => planner.map.zoom(1 / 1.5),
    showWorld: () => planner.map.showWorld(),
    showHome: site ? () => planner.map.showHome() : null,
    homeName: 'Factory',
    scale: scaleFor(view.k, narrow),
  };
}
