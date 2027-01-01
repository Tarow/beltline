import type { ItemId, Point, Viewport } from '../types';
import { NODES } from '../data/world';
import { isPlaced } from '../plan/content';
import { paintTerrain } from '../map/paintTerrain';
import { pickNodes } from '../map/siting';
import { distance, isAtSea, keepOnMap, nearestLand } from '../map/terrain';
import type { Planner } from './Planner';
import { DRAG_THRESHOLD, keepUnscrolled } from './StageController';
import { FRESH_MAP } from './state';
import { pinch, pointerIn, scaled, wheelFactor, zoomAround } from './viewport';

const GLIDE_MS = 420;
/** How far one press of an arrow key moves the pin, in metres. */
const NUDGE_STEP = 20;
/** Near enough to see what is around a place, in pixels for each metre. */
const CLOSE_LOOK = 0.25;
/** On touch screens, a note next to a node leaves by itself. */
const TIP_MS = 1800;
const MY_PIN = '.pin.mine';
const FIRST_SPOT = '.choice .look';

const prefersNoMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const hasNoHover = () => window.matchMedia('(hover: none)').matches;

/** Next to a node, not on top of it. */
const beside = ({ x, y }: Point) => nearestLand({ x: x + 50, y: y + 50 });

/** All factories, a quick plan that tries out places, or a factory in its place. */
export type MapMode = 'overview' | 'trial' | 'factory';

/** What is on screen right now. The view model updates this on every redraw. */
export interface MapFrame {
  view: Viewport;
  middle: Point;
  clamp: (k: number) => number;
  /** The whole map. */
  world: () => Viewport;
  /** This factory and its nodes, or the whole map if it has no place yet. */
  home: () => Viewport;
  /** The view that has this point well inside the part that no panel covers, moved no further than needed. */
  bringIn: (p: Point) => Viewport;
  isClear: (p: Point) => boolean;
  /** The part of the map that no panel covers, in pixels on screen. */
  free: { left: number; right: number; top: number; bottom: number };
  /** Under the side panel or the zoom bar. */
  isHidden: (p: Point) => boolean;
  /** How far the panel reaches over the map from the left. */
  covered: number;
  /** Whether the map has all the space, and the overview opens on top of it. */
  isOverlaid: boolean;
  mode: MapMode;
  /** The ore that is highlighted. */
  ore: ItemId | null;
}

/** Moving around the map, and placing the factory and its nodes on it. */
export class MapController {
  frame: MapFrame | null = null;
  /** True during a drag. Unlike the state, this is up to date between redraws. */
  isDragging = false;
  /** Where the pointer is, in metres, for others in a group. It isn't in the state, because nothing here shows it. */
  pointer: Point | null = null;

  /** Puts the pin back where it was, during a drag of it. */
  cancelDrag: (() => void) | null = null;
  private element: HTMLElement | null = null;
  private detach: (() => void) | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private painted: { key: string; paint: (canvas: HTMLCanvasElement) => void } | null = null;
  private animation = 0;
  private tipTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly planner: Planner) {}

  /** Whether a drag moves the pin, and not the map. */
  get isCarrying() {
    return !!this.cancelDrag;
  }

  /** Forgets what belongs to the plan that was on screen. */
  reset() {
    this.stopGliding();
    this.cancelDrag = null;
  }

  // ---- Placing

  /**
   * Moves the pin. A quick plan only tries the place out.
   *
   * @param nodes the ones that come with a suggested place. Anywhere else, the plan keeps those chosen by hand.
   */
  place(at: Point, nodes?: number[]) {
    const { state } = this.planner;
    const isMove = !!state.site && !nodes;
    const isTrial = !isPlaced(state);
    this.planner.change({
      ...FRESH_MAP,
      site: keepOnMap(at),
      isTrial,
      autoNodes: isTrial && (!isMove || state.autoNodes),
      nodes: nodes ?? state.nodes,
    });
    if (!isMove) this.showFactory();
    this.focusOn(MY_PIN);
  }
  /** Makes the place that is tried out final. */
  settle() {
    this.planner.change({ isTrial: false, autoNodes: false, mapView: this.frame?.view ?? null });
    this.focusOn(MY_PIN);
  }

  /** Builds next to a node. */
  placeNear(node: Point) {
    this.place(beside(node));
  }
  /** Selects an empty place in the world for a new factory. Null selects nothing, and leaves the plan that is open. */
  offerPlace(newAt: Point | null) {
    const mapView = this.frame?.view ?? null;
    if (this.planner.isPlanOpen) this.planner.openPage('map');
    this.planner.setState({ newAt, tip: null, mapView, ...(newAt ? {} : { picked: [] }) });
  }
  /** Selects a node in the world for a new factory, which goes between all of them, or lets go of it. */
  pickNode(index: number) {
    const { picked: before } = this.planner.state;
    const picked = before.includes(index) ? before.filter((i) => i !== index) : [...before, index];
    const sum = (axis: 'x' | 'y') => picked.reduce((a, i) => a + NODES[i][axis], 0) / picked.length;
    this.offerPlace(picked.length ? beside({ x: sum('x'), y: sum('y') }) : null);
    this.planner.setState({ picked });
  }

  /** In the middle of what is on screen, for people who don't point at the map. The arrow keys do the rest. */
  placeInMiddle() {
    if (!this.frame) return;
    const { view, middle } = this.frame;
    const at = keepOnMap({ x: (middle.x - view.x) / view.k, y: (middle.y - view.y) / view.k });
    this.place(nearestLand(at));
  }

  /** Whether the nodes of a trial follow its pin. Turned off, it keeps the ones it has. */
  pickForMe(autoNodes: boolean) {
    const { planner, frame } = this;
    planner.change({ autoNodes, mapView: frame?.view ?? null });
    if (!frame) return;
    const { view, isClear } = frame;
    if (!planner.state.nodes.every((i) => isClear(scaled(NODES[i], view.k)))) this.showFactory();
  }
  /** After a change to the plan on screen, or to what others use. */
  followNodes() {
    const { planner } = this;
    const { autoNodes, isTrial, shared } = planner.state;
    // Behind another page there is no plan to work out.
    if (!autoNodes || !isTrial || shared || !planner.isPlanOpen) return;
    const nodes = this.nearestNodes();
    if (nodes) planner.state = { ...planner.state, nodes };
  }
  /** The nearest free nodes that cover the plan. Null if it has these already, or no place yet. */
  nearestNodes(): number[] | null {
    const { planner } = this;
    const { site, miner, minerSpeed, nodes } = planner.state;
    if (!site) return null;
    const { nodeUse, owners } = planner.derive();
    const nearest = planner.cache.latest(
      'nearest nodes',
      [nodeUse.needs, site, owners, miner, minerSpeed],
      () => pickNodes(nodeUse.needs, site, owners, miner, minerSpeed).nodes,
    );
    return String(nearest) === String(nodes) ? null : nearest;
  }

  /** Takes a node, or gives it back. */
  toggleNode(index: number) {
    const { state } = this.planner;
    const { site, nodes } = state;
    if (!site || !this.frame) return;
    this.planner.change({
      autoNodes: false,
      nodes: nodes.includes(index) ? nodes.filter((i) => i !== index) : [...nodes, index].sort((a, b) => a - b),
      mapView: this.frame.view,
    });
  }

  /** Moves the pin with the arrow keys. */
  nudge(dx: number, dy: number) {
    const { planner, frame } = this;
    const { site } = planner.state;
    if (!site || !frame) return;
    const to = keepOnMap({ x: site.x + dx * NUDGE_STEP, y: site.y + dy * NUDGE_STEP });
    // Out at sea only the way back is open.
    if (isAtSea(to) && distance(to, nearestLand(to)) >= distance(site, nearestLand(site))) return;
    const { view } = frame;
    // The map comes along when the pin would leave the part in sight.
    const step = NUDGE_STEP * view.k;
    const mapView = frame.isClear(scaled(to, view.k))
      ? view
      : { ...view, x: view.x - dx * step, y: view.y - dy * step };
    planner.nudge('pin', { site: to, mapView });
  }

  /** Opens a plan on the map. A quick plan gets places suggested. False if there is no such plan. */
  openFactory(id: string) {
    const { planner } = this;
    const mapView = planner.isOnMap && this.frame ? this.frame.view : null;
    if (!planner.openPlan(id)) return false;
    planner.setState({ tab: 'map', mapView });
    this.afterRedraw(() => {
      const { site } = planner.state;
      // From the world to a factory in sight, only the panel changes.
      if (!site || !this.frame!.isClear(scaled(site, this.frame!.view.k))) this.showHome();
    });
    this.focusOn(planner.state.site ? MY_PIN : FIRST_SPOT);
    return true;
  }
  /** Shows the nodes of a raw material, for the plan on screen. */
  showNodes(ore: ItemId) {
    const { planner } = this;
    planner.showTab('map');
    planner.setState({ ore, ...(planner.isNarrow ? { open: null } : {}) });
  }
  /**
   * Opens the world, from a plan on the map by zooming out of it.
   *
   * @param isBack for someone who was there before, so the view stays
   */
  showAll(isBack = false) {
    const { planner } = this;
    const wasOnMap = planner.isOnMap;
    if (wasOnMap) this.offerPlace(null);
    else planner.openPage('map');
    if (isBack) return;
    if (wasOnMap) this.showWorld();
    else planner.setState({ mapView: 'world' });
  }
  /** Gets the nodes of an open raw material out from under its details. */
  uncoverNodes(ore: ItemId) {
    this.afterRedraw(() => {
      const { view, isClear } = this.frame!;
      const own = this.planner.state.nodes.filter((i) => NODES[i].item === ore);
      if (!own.every((i) => isClear(scaled(NODES[i], view.k)))) this.showHome();
    });
  }

  /** Shows only the factories that make or use a part, or with null all of them again. */
  showPart(mapPart: ItemId | null) {
    this.planner.setState({ mapPart });
    this.planner.focus.rescue(mapPart ? '.part-back' : '.parts-fold');
  }
  /** Whether the overview is open on top of the map. */
  get isOverviewOnTop() {
    return this.planner.state.page === 'map' && this.planner.state.overviewOpen && !!this.frame?.isOverlaid;
  }
  /** Opens or closes the overview on top of the map. What it was searched for stays. */
  showOverview(overviewOpen: boolean) {
    this.planner.setState({ overviewOpen });
    this.planner.focus.rescue(overviewOpen ? '.side-close' : '.side-open');
  }

  /** Leaves the innermost thing open on the map, such as the highlighted ore. */
  stepBack() {
    const { planner } = this;
    const { dialog, open, ore, newAt, mapQuery, mapPart } = planner.state;
    if (this.isDragging && this.cancelDrag) {
      this.cancelDrag();
      return true;
    }
    if (!planner.isOnMap || dialog || !this.frame || (planner.isPlanOpen && open)) return false;
    if (this.isOverviewOnTop) this.showOverview(false);
    else if (ore && this.frame.ore) planner.setState({ ore: null });
    else if (planner.isPlanOpen) return false;
    else if (newAt) this.offerPlace(null);
    else if (mapPart) this.showPart(null);
    else if (mapQuery) planner.setState({ mapQuery: '' });
    else return false;
    return true;
  }

  showTip(index: number) {
    if (this.isDragging) return;
    if (this.planner.state.tip !== index) this.planner.setState({ tip: index });
    clearTimeout(this.tipTimer);
    if (hasNoHover()) this.tipTimer = setTimeout(() => this.planner.setState({ tip: null }), TIP_MS);
  }

  // ---- Moving the view

  private stopGliding() {
    if (this.animation) cancelAnimationFrame(this.animation);
    this.animation = 0;
  }

  /** @param keep what to remember at the end: a view that refits when the window changes, or this exact one */
  glideTo(to: Viewport, keep: Viewport | 'world' | null = to) {
    this.stopGliding();
    const from = this.frame?.view;
    if (!from || prefersNoMotion()) {
      this.planner.setState({ mapView: keep });
      return;
    }
    const start = performance.now();
    const step = (time: number) => {
      const progress = Math.min(1, Math.max(0, (time - start) / GLIDE_MS));
      this.animation = progress < 1 ? requestAnimationFrame(step) : 0;
      this.planner.setState({ mapView: progress === 1 ? keep : between(from, to, 1 - Math.pow(1 - progress, 3)) });
    };
    this.animation = requestAnimationFrame(step);
  }
  showWorld() {
    if (this.frame) this.glideTo(this.frame.world(), 'world');
  }
  showHome() {
    if (this.frame) this.glideTo(this.frame.home(), null);
  }
  /** Brings this factory into view once the change before it is on screen. */
  showFactory() {
    this.afterRedraw(() => this.showHome());
  }
  private afterRedraw(run: () => void) {
    this.stopGliding();
    this.animation = requestAnimationFrame(() => {
      if (this.planner.isOnMap && this.frame) run();
    });
  }
  /** Goes to a place that someone else points at. */
  showPlace(at: Point) {
    this.afterRedraw(() => {
      const { view, middle, clamp } = this.frame!;
      const k = clamp(Math.max(view.k, CLOSE_LOOK));
      this.glideTo({ k, x: middle.x - at.x * k, y: middle.y - at.y * k });
    });
  }
  zoom(factor: number) {
    if (!this.frame) return;
    const { view, clamp, middle } = this.frame;
    this.glideTo(zoomAround(view, clamp(view.k * factor), middle));
  }
  /** Brings something the keyboard has reached out from under a panel. `p` is in map pixels. */
  revealFocused(e: FocusEvent, p: Point) {
    const isKeyboard = (e.currentTarget as Element).matches(':focus-visible');
    if (isKeyboard && this.frame && !this.frame.isClear(p)) this.glideTo(this.frame.bringIn(p));
  }
  /** On a small screen, the map can be scrolled away. */
  scrollIntoView() {
    if (this.planner.isNarrow)
      this.element?.scrollIntoView({ block: 'start', behavior: prefersNoMotion() ? 'auto' : 'smooth' });
  }
  /** Moves the focus along when the button that had it goes away. */
  private focusOn(selector: string) {
    this.planner.focus.rescue(selector);
  }

  // ---- The terrain, painted on a canvas

  readonly canvasRef = (canvas: HTMLCanvasElement | null) => {
    this.canvas = canvas;
    if (canvas) this.painted?.paint(canvas);
  };
  /** Paints together with everything else on the map, so the two never drift apart. */
  paint(view: Viewport, width: number, height: number, dark: boolean) {
    const key = JSON.stringify([view, width, height, dark]);
    if (this.painted?.key === key) return;
    this.painted = { key, paint: (canvas) => paintTerrain(canvas, view, width, height, dark) };
    if (this.canvas) this.painted.paint(this.canvas);
  }

  // ---- Pointers

  readonly ref = (element: HTMLElement | null) => {
    this.detach?.();
    this.element = element;
    this.detach = element && this.listen(element);
  };

  private listen(element: HTMLElement) {
    const { planner } = this;
    const viewNow = () => this.frame!.view;
    const pointers = new Map<number, Point>();
    let start: { view: Viewport; points: Point[] } = { view: { k: 1, x: 0, y: 0 }, points: [] };
    let moved = false;
    let pin: { from: Point; finish: ReturnType<Planner['beginDrag']> } | null = null;
    const restart = () => (start = { view: viewNow(), points: [...pointers.values()] });

    const down = (e: PointerEvent) => {
      if (e.button) return;
      this.stopGliding();
      pointers.set(e.pointerId, pointerIn(element, e));
      if (pointers.size > 1) dropPin();
      restart();
      if (pointers.size > 1) return;
      moved = false;
      const { site: from } = planner.state;
      const onPin = (e.target as Element).closest('[data-pin=mine], [data-over=mine]');
      pin = onPin && from ? { from, finish: planner.beginDrag() } : null;
      this.cancelDrag = pin && cancel;
    };

    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, pointerIn(element, e));
      const now = [...pointers.values()];
      const { view, points } = start;
      const dx = now[0].x - points[0].x;
      const dy = now[0].y - points[0].y;
      const isPinch = now.length > 1;
      if (!isPinch && !moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      moved = true;
      this.isDragging = true;
      if (isPinch) planner.setState({ mapView: pinch(view, points, now, this.frame!.clamp), mapBusy: true, tip: null });
      else if (pin) {
        // Someone else has deleted the factory under the pointer.
        if (!this.isCarrying) return;
        const site = keepOnMap({ x: pin.from.x + dx / view.k, y: pin.from.y + dy / view.k });
        planner.setState({ site, mapView: view, tip: null });
      } else planner.setState({ mapView: { ...view, x: view.x + dx, y: view.y + dy }, mapBusy: true, tip: null });
    };

    const cancel = () => {
      const back = pin!.from;
      pin = null;
      this.cancelDrag = null;
      this.isDragging = false;
      pointers.clear();
      planner.setState({ site: back });
    };
    const dropPin = () => {
      const dropped = this.isCarrying ? pin : null;
      pin = null;
      this.cancelDrag = null;
      let { site } = planner.state;
      if (!dropped || !moved || !site) return;
      const isLost = isAtSea(site);
      if (isLost) {
        const { x, y } = nearestLand(site);
        site = { x: Math.round(x), y: Math.round(y) };
        planner.setState({ site });
      }
      dropped.finish();
      // For the others, it would go back to the old place until this is saved.
      if (planner.store.shared) planner.flush();
      if (isLost) planner.say('Moved to the nearest land.');
      const at = scaled(site, viewNow().k);
      // Dropped under the side panel or the zoom bar, the pin would be gone.
      if (this.frame!.isHidden(at)) this.glideTo(this.frame!.bringIn(at));
    };

    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      restart();
      if (pointers.size) return;
      dropPin();
      this.isDragging = false;
      planner.setState({ mapBusy: false });
      // The click that ends a drag comes right after this. Later ones are real.
      setTimeout(() => (moved = false), 0);
    };

    const click = (e: MouseEvent) => {
      // Clicks from the keyboard have no detail.
      if (moved && e.detail) {
        e.stopPropagation();
        e.preventDefault();
        return;
      }
      if (!this.frame || (e.target as Element).closest('button, .road-line')) return;
      const p = pointerIn(element, e);
      const view = viewNow();
      planner.setState({ mapView: view });
      const at = keepOnMap({ x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k });
      if (this.frame.mode === 'overview') this.offerPlace(isAtSea(at) ? null : at);
      // A factory isn't left, or moved, by a click that just missed a node.
      if (this.frame.mode !== 'trial') return;
      this.place(nearestLand(at));
      if (isAtSea(at)) planner.say('Placed on the nearest land.');
    };

    const point = (at: Point | null) => {
      if (!planner.store.shared) return;
      this.pointer = at;
      planner.announce();
    };
    const hover = (e: PointerEvent) => {
      const { view } = this.frame!;
      const p = pointerIn(element, e);
      point({ x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k });
    };
    const leave = () => point(null);

    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.stopGliding();
      const view = viewNow();
      const k = this.frame!.clamp(view.k * wheelFactor(e));
      planner.setState({ mapView: zoomAround(view, k, pointerIn(element, e)), tip: null });
    };

    const listeners = new AbortController();
    const { signal } = listeners;
    element.addEventListener('pointerdown', down, { signal });
    window.addEventListener('pointermove', move, { signal });
    window.addEventListener('pointerup', up, { signal });
    window.addEventListener('pointercancel', up, { signal });
    element.addEventListener('pointermove', hover, { signal });
    element.addEventListener('pointerleave', leave, { signal });
    window.addEventListener('blur', leave, { signal });
    element.addEventListener('click', click, { signal, capture: true });
    element.addEventListener('wheel', wheel, { signal, passive: false });
    keepUnscrolled(element, signal);
    return () => {
      listeners.abort();
      this.stopGliding();
      this.isDragging = false;
      this.pointer = null;
      planner.announce();
      clearTimeout(this.tipTimer);
      const { mapBusy, tip } = planner.state;
      if (mapBusy || tip !== null) planner.setState({ mapBusy: false, tip: null });
    };
  }
}

/** A view on the way from one to another. Moves in step with the zoom, so the target does not swing away on the way there. */
function between(from: Viewport, to: Viewport, eased: number): Viewport {
  const k = from.k * Math.pow(to.k / from.k, eased);
  const f = Math.abs(to.k - from.k) < 1e-6 ? eased : (1 / from.k - 1 / k) / (1 / from.k - 1 / to.k);
  const centreX = -from.x / from.k + f * (from.x / from.k - to.x / to.k);
  const centreY = -from.y / from.k + f * (from.y / from.k - to.y / to.k);
  return { k, x: -centreX * k, y: -centreY * k };
}
