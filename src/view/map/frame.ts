import type { Point, Viewport } from '../../types';
import type { MapFrame, MapMode } from '../../planner/MapController';
import type { ViewContext } from '../context';
import { DETAILS_WIDTH } from '../stage';

const MAX_ZOOM = 2.2;
/** Below this, the panel would take too much of the map. */
const OVERLAY_WIDTH = 1100;
/** What the page has above and below the map on a small screen. */
const PHONE_BARS = 104;
/** What a phone shows of the map. The rest is for the amounts above it and the nodes below. */
const PHONE_SHARE = 0.46;
/** On a phone held sideways, the panel below the map has to stay in reach. */
const LOW_HEIGHT = 600;
/** What such a phone needs for its bars and the start of that panel. */
const LOW_REST = 180;
/** What the places for a quick plan cover at the top of the map, and on a phone. */
const PLACES_HEIGHT = 110;
const PHONE_PLACES_HEIGHT = 44;
/** How much higher the map is on a phone while there is a place to choose, for those and the button below them. */
const PHONE_TRIAL_EXTRA = 90;
/** The part of the world that has land on it. */
const LAND = [
  { x: -2950, y: -3100 },
  { x: 4100, y: 2950 },
];

/** Fits the map in the space the panels leave free. */
export function frameMap(
  { state, width, height: windowHeight, narrow, open, detailsBeside }: ViewContext,
  mode: MapMode,
  hasFactories: boolean,
  /** What to show at first. Null is the whole map. */
  subject: Point[] | null,
): MapFrame & { height: number } {
  const isOverlaid = mode === 'overview' && hasFactories && width < OVERLAY_WIDTH;
  const covered = narrow || isOverlaid ? 0 : 320;
  const right = open && detailsBeside ? width - DETAILS_WIDTH : width;
  const openHeight =
    windowHeight < LOW_HEIGHT
      ? Math.min(340, windowHeight - LOW_REST)
      : Math.max(300, Math.round(windowHeight * PHONE_SHARE)) + (mode === 'trial' ? PHONE_TRIAL_EXTRA : 0);
  const height = narrow ? Math.max(180, isOverlaid ? windowHeight - PHONE_BARS : openHeight) : windowHeight;
  const isLow = narrow && height < 340;
  const places = mode !== 'trial' || isLow ? 0 : narrow ? PHONE_PLACES_HEIGHT : PLACES_HEIGHT;
  const padding = narrow
    ? { left: 30, right: 30, top: height < 340 ? 40 : 74, bottom: height < 340 ? 64 : places ? 140 : 84 }
    : { left: covered + 52, right: width - right + 56, top: 76, bottom: 96 };
  // Below the places to choose from.
  padding.top += places;
  const middle = { x: (padding.left + width - padding.right) / 2, y: (padding.top + height - padding.bottom) / 2 };

  const fitZoom = (w: number, h: number) =>
    Math.min(MAX_ZOOM, (width - padding.left - padding.right) / w, (height - padding.top - padding.bottom) / h);
  const minZoom = Math.max(0.03, fitZoom(LAND[1].x - LAND[0].x, LAND[1].y - LAND[0].y)) * 0.75;
  const clamp = (k: number) => Math.max(minZoom, Math.min(MAX_ZOOM, k));
  const fit = (points: Point[], minSpan: number): Viewport => {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = clamp(fitZoom(Math.max(minSpan, x1 - x0), Math.max(minSpan, y1 - y0)));
    return { k, x: middle.x - ((x0 + x1) / 2) * k, y: middle.y - ((y0 + y1) / 2) * k };
  };
  const world = () => fit(LAND, 100);
  const home = () => (subject?.length ? fit(subject, 420) : world());

  const view = state.mapView === 'world' ? world() : (state.mapView ?? home());
  const free = narrow
    ? { left: 50, right: width - 50, top: places ? 66 + places : 24, bottom: height - 84 }
    : { left: covered + 50, right: right - 60, top: 36 + places, bottom: height - 90 };
  const toScreen = (p: Point) => ({ x: view.x + p.x, y: view.y + p.y });
  const shiftInto = (v: number, low: number, high: number) => Math.max(low - v, Math.min(high - v, 0));
  return {
    view,
    height,
    middle: { x: middle.x, y: height / 2 },
    clamp,
    world,
    home,
    isClear: (p) => {
      const { x, y } = toScreen(p);
      return x > free.left && x < free.right && y > free.top && y < free.bottom;
    },
    isHidden: (p) => {
      const { x, y } = toScreen(p);
      return x < covered || x > right || (isOverlaid && x < 160 && y < 60) || y > height - 70;
    },
    bringIn: (p) => {
      const { x, y } = toScreen(p);
      return {
        k: view.k,
        x: view.x + shiftInto(x, free.left + 40, free.right - 40),
        y: view.y + shiftInto(y, free.top + 40, free.bottom - 40),
      };
    },
    free,
    covered,
    isOverlaid,
    mode,
    ore: null,
  };
}
