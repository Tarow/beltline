import { oreColor } from '../../chart/colors';
import { itemIcon } from '../../core/catalog';
import { NODES } from '../../data/world';
import type { SaveChoice } from '../../planner/state';
import { fitTo, scaled } from '../../planner/viewport';
import { middleOf, nodesOf, type FoundFactory } from '../../save/found';
import type { SavedBuilding } from '../../save/types';
import type { Point, Viewport } from '../../types';
import type { ViewContext } from '../context';
import { LAND, MAX_ZOOM } from '../map/frame';

/** What the dialog takes, see `.found-body` in the styles. */
const DIALOG_WIDTH = 1120;
const MARGIN = 24;
const PHONE_HEIGHT = 190;
/** What the dialog has besides the map, with room for the details below it. */
const REST = 460;
/** The dialog takes this much of the height of the window. */
const DIALOG_SHARE = 0.84;
/** Zoomed in further than this, there is room for pictures. */
const CLOSE = 0.2;
/** Roughly what a machine takes up, in metres. */
const MACHINE = 9;
/** Zoomed out, machines are still at least this many pixels. */
const MIN_DOT = 2.5;

/** All places as one path of dots, in metres. */
const dotsAt = (places: Point[]) => places.map(({ x, y }) => `M${x} ${y}h0`).join('');

/** What of it stands together. A miner can be far away from what it feeds. */
const bodyOf = (buildings: SavedBuilding[]) => {
  const machines = buildings.filter((b) => b.kind !== 'miner');
  return machines.length ? machines : buildings;
};

/** The size of the map, and how wide the list next to it is. */
export function foundSize({ width, height, narrow }: Pick<ViewContext, 'width' | 'height' | 'narrow'>) {
  const dialog = Math.min(DIALOG_WIDTH, width - MARGIN);
  const list = narrow ? dialog : Math.round(Math.min(420, dialog * 0.42));
  return {
    dialog,
    list,
    width: narrow ? dialog : dialog - list,
    height: narrow ? PHONE_HEIGHT : Math.max(180, Math.min(520, Math.round(height * DIALOG_SHARE) - REST)),
  };
}

/** Where everything in a save stands, next to what is here already. */
export function buildFoundMap(ctx: ViewContext, choice: SaveChoice, nameOf: (f: FoundFactory) => string) {
  const { planner, dark } = ctx;
  const { game, found, picked, shown, mapView } = choice;
  const { saveImport } = planner;
  const { width, height } = foundSize(ctx);
  const padding = { x: 36, top: 56, bottom: 56 };
  const middle = { x: width / 2, y: (padding.top + height - padding.bottom) / 2 };
  const fitZoom = (w: number, h: number) =>
    Math.min(MAX_ZOOM, (width - 2 * padding.x) / w, (height - padding.top - padding.bottom) / h);
  const minZoom = fitTo(LAND, 100, middle, fitZoom).k * 0.75;

  // The places never change, only how they are grouped.
  const shapes = planner.cache.latest(
    'found shapes',
    found.map((f) => [f.id, f.parts.length]),
    () =>
      found.map((f) => {
        const buildings = f.parts.flat().map((i) => game.buildings[i]);
        return {
          id: f.id,
          at: middleOf(buildings),
          top: Math.min(...bodyOf(buildings).map((b) => b.y)),
          buildings,
          dots: dotsAt(buildings),
          nodes: nodesOf(buildings),
        };
      }),
  );
  const own = shapes.find((s) => s.id === shown);
  const all = () =>
    fitTo(
      shapes.flatMap((s) => s.buildings),
      260,
      middle,
      fitZoom,
    );
  const home = () => (own ? fitTo([...own.buildings, ...own.nodes.map((i) => NODES[i])], 260, middle, fitZoom) : all());
  const view: Viewport = mapView === 'all' ? all() : (mapView ?? home());
  const { k } = view;
  saveImport.map.frame = { view, middle, clamp: (z) => Math.max(minZoom, Math.min(MAX_ZOOM, z)), all, home };
  saveImport.map.terrain.paint(view, width, height, dark);

  const isClose = k > CLOSE;
  const toMap = (p: Point) => scaled(p, k);
  return {
    ref: saveImport.map.ref,
    canvasRef: saveImport.map.terrain.ref,
    width,
    height,
    view,
    /** In metres, so that they stay the same while the map moves. */
    dots: shapes.map((s) => ({ id: s.id, path: s.dots, isShown: s.id === shown })),
    dotSize: Math.max(MACHINE, MIN_DOT / k),
    nodes: (own?.nodes ?? []).map((i) => {
      const from = toMap(NODES[i]);
      const to = toMap(own!.at);
      return { index: i, ...from, color: oreColor(NODES[i].item), line: `M${from.x} ${from.y}L${to.x} ${to.y}` };
    }),
    pins: shapes.map((s, i) => {
      const isShown = s.id === shown;
      const isOn = picked.includes(s.id);
      return {
        id: s.id,
        // Up close, the name is above the machines instead of on top of them.
        ...toMap(isClose ? { x: s.at.x, y: s.top } : s.at),
        name: nameOf(found[i]),
        icons: found[i].products.slice(0, isShown ? 2 : 1).map(itemIcon),
        isShown,
        isOn,
        isClose,
        label: `Show ${nameOf(found[i])} on the map`,
        show: () => saveImport.show(s.id, true),
      };
    }),
    /** Factories that are here already. */
    known: planner.network
      .factories()
      .flatMap((f) => (f.at ? [{ id: f.id, name: `${f.name}, already here`, ...toMap(f.at) }] : [])),
    zoomIn: () => saveImport.map.zoom(1.5),
    zoomOut: () => saveImport.map.zoom(1 / 1.5),
    showAll: () => saveImport.map.showAll(),
    showHome: own ? () => saveImport.map.showHome() : null,
  };
}
