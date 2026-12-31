import type { ItemId, Point, Rates, Solution, Target, Viewport } from '../types';
import { NODES } from '../data/world';
import { isMiner, type Machines } from '../map/mining';
import { paintTerrain } from '../map/paintTerrain';
import { covers, freeAt, nodeNeeds, pickNodes, type NodeClaims } from '../map/siting';
import { distance, isAtSea, keepOnMap, nearestLand } from '../map/terrain';
import { incomingOf, minedNodes, type PlanContent } from '../plan/content';
import type { NodeUse, Planner } from './Planner';
import { DRAG_THRESHOLD, keepUnscrolled } from './StageController';
import { pinch, pointerIn, wheelFactor, zoomAround } from './viewport';

const GLIDE_MS = 420;
/** How far one press of an arrow key moves the pin, in metres. */
const NUDGE_STEP = 20;
/** Near enough to see what is around a place, in pixels for each metre. */
const CLOSE_LOOK = 0.25;
/** On touch screens, a note next to a node leaves by itself. */
const TIP_MS = 1800;
const MY_PIN = '.pin.mine';

const prefersNoMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const hasNoHover = () => window.matchMedia('(hover: none)').matches;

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
  fitFactory: (at: Point, nodes: number[]) => Viewport;
  isClear: (p: Point) => boolean;
  /** The part of the map that no panel covers, in pixels on screen. */
  free: { left: number; right: number; top: number; bottom: number };
  /** Under the side panel or the zoom bar. */
  isHidden: (p: Point) => boolean;
  /** Looking for a place, so a click on the map picks one. */
  looking: boolean;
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
  /** The nodes a shared plan came with, until something is changed that they depend on. */
  private received: { key: string; nodes: number[] } | null = null;

  constructor(private readonly planner: Planner) {}

  /** Whether a drag moves the pin, and not the map. */
  get isCarrying() {
    return !!this.cancelDrag;
  }

  /** Forgets what belongs to the plan that was on screen. */
  reset() {
    this.received = null;
    this.stopGliding();
  }

  // ---- Which nodes the factory uses

  /**
   * The nearest nodes with something left follow the pin and the plan until someone picks them by hand, whichever tab is
   * open. This brings the state up to date with them; it is part of working out the plan, so it doesn't count as a change.
   */
  followPlan(solution: Solution, claims: NodeClaims): { nodes: number[]; nodeUse: NodeUse } {
    const { nodes, nodeUse } = this.nodesFor(solution, claims);
    if (nodes !== this.planner.state.nodes) this.planner.state = { ...this.planner.state, nodes };
    return { nodes, nodeUse };
  }

  /** The nodes that feed the factory if it is made this way. */
  nodesFor(solution: Solution, claims: NodeClaims): { nodes: number[]; nodeUse: NodeUse } {
    const { state } = this.planner;
    const needs = nodeNeeds(solution, incomingOf(state));
    const nodes = this.chooseNodes(needs, claims);
    return { nodes, nodeUse: this.useOf(state, needs, nodes, claims) };
  }

  /** What these nodes give a plan, and what it lacks. */
  private useOf(plan: PlanContent, needs: Target[], nodes: number[], claims: NodeClaims): NodeUse {
    const { site, miner, minerSpeed } = plan;
    const output: Rates = {};
    nodes.forEach((i) => {
      const node = NODES[i];
      output[node.item] = (output[node.item] ?? 0) + freeAt(node, claims, miner, minerSpeed);
    });
    // Nodes chosen by hand stay as they are when the plan grows, and the map can run out of free ones.
    const lacks = site
      ? needs
          .filter((n) => !covers(output[n.id] ?? 0, n.rate))
          .map((n) => ({ id: n.id, rate: n.rate - (output[n.id] ?? 0) }))
      : [];
    return { claims, needs, output, lacks };
  }

  private chooseNodes(needs: Target[], claims: NodeClaims): number[] {
    const { shared, site, miner, minerSpeed, nodes } = this.planner.state;
    if (!site) return nodes;
    if (shared) {
      // The sender's other plans are not known here, so a shared plan keeps the nodes it came with.
      const key = JSON.stringify([needs, site, miner, minerSpeed]);
      this.received ??= { key, nodes };
      if (this.received.key === key && this.received.nodes.length) return this.received.nodes;
    }
    if (!site.auto) return nodes;
    const built = minedNodes(this.planner.state);
    return this.planner.cache.get(
      ['nodes', needs, site, claims, miner, minerSpeed, built],
      () => pickNodes(needs, site, claims, miner, minerSpeed, built).nodes,
    );
  }

  // ---- Placing

  place(at: Point) {
    const { x, y } = keepOnMap(at);
    const isFirst = !this.planner.state.site;
    this.planner.change({ site: { x, y, auto: true }, nodes: [], finding: false, spot: null, tip: null, ore: null });
    if (isFirst) this.placeBuilt();
    this.showFactory();
    this.focusOn(MY_PIN);
  }

  /** Miners that were ticked before the plan had a place are taken to stand on the first nodes it gets. */
  private placeBuilt() {
    const { planner } = this;
    const built = { ...planner.state.built };
    planner.derive().mining.items.forEach(({ id, machines }) => {
      if (!built[id]) return;
      const place = (m: Machines) => {
        const nodes = machines.find(
          (x) => x.machine === m.machine || (isMiner(x.machine) && isMiner(m.machine)),
        )?.nodes;
        return m.nodes || !nodes ? m : { ...m, nodes: nodes.slice(0, m.count) };
      };
      built[id] = { ...built[id], machines: built[id].machines.map(place) };
    });
    planner.setState({ built });
  }

  /** Next to a node, not on top of it. */
  placeNear({ x, y }: Point) {
    this.place(nearestLand({ x: x + 50, y: y + 50 }));
  }

  /** In the middle of what is on screen, for people who don't point at the map. The arrow keys do the rest. */
  placeInMiddle() {
    if (!this.frame) return;
    const { view, middle } = this.frame;
    const at = keepOnMap({ x: (middle.x - view.x) / view.k, y: (middle.y - view.y) / view.k });
    this.place(nearestLand(at));
  }

  /** Takes a node, or gives it back. From then on the nodes stay as they are picked. */
  toggleNode(index: number) {
    const { state } = this.planner;
    const { site, nodes } = state;
    if (!site || !this.frame) return;
    this.planner.change({
      site: { ...site, auto: false },
      nodes: nodes.includes(index) ? nodes.filter((i) => i !== index) : [...nodes, index].sort((a, b) => a - b),
      mapView: this.frame.view,
    });
  }

  /** Moves the pin with the arrow keys. */
  nudge(dx: number, dy: number) {
    const { planner, frame } = this;
    const { site } = planner.state;
    if (!site || !frame) return;
    const to = keepOnMap({ ...site, x: site.x + dx * NUDGE_STEP, y: site.y + dy * NUDGE_STEP });
    // Out at sea only the way back is open.
    if (isAtSea(to) && distance(to, nearestLand(to)) >= distance(site, nearestLand(site))) return;
    const { view } = frame;
    // The map comes along when the pin would leave the part in sight.
    const step = NUDGE_STEP * view.k;
    const mapView = frame.isClear({ x: to.x * view.k, y: to.y * view.k })
      ? view
      : { ...view, x: view.x - dx * step, y: view.y - dy * step };
    planner.nudge('pin', { site: { ...site, ...to }, mapView });
  }

  findPlace() {
    if (!this.frame) return;
    this.planner.setState({ finding: true, spot: null, tip: null, ore: null, mapView: this.frame.view });
    this.showWorld();
    this.scrollIntoView();
    this.focusOn('.choice .look');
  }
  /** Takes the plan off the map, which gives its nodes back. */
  clearPlace() {
    const { planner } = this;
    planner.change({ site: null, nodes: [], finding: false, spot: null, tip: null, ore: null });
    this.showWorld();
    this.scrollIntoView();
    this.focusOn('.choice .look');
    planner.say('This plan has no place now.', { label: 'Undo', run: () => planner.undo() });
  }
  keepPlace() {
    this.planner.setState({ finding: false, spot: null, ore: null, tip: null });
    this.showFactory();
    this.focusOn(MY_PIN);
  }

  /** Goes to another plan, or shows what the save says about a factory. */
  openFactory(id: string) {
    if (this.planner.state.game?.factories.some((f) => f.id === id)) {
      this.select(id);
      return;
    }
    const mapView = this.frame?.view ?? null;
    if (!this.planner.openPlan(id)) return;
    this.planner.setState({ tab: 'map', mapView });
    this.showFactory();
    this.focusOn(MY_PIN);
  }

  select(id: string | null) {
    this.planner.setState({ selected: id, mapView: this.frame?.view ?? null });
    this.focusOn(id ? '.standing-title' : MY_PIN);
  }

  /**
   * Leaves the innermost thing open on the map: a factory from the save, the highlighted ore, the tried spot, or the
   * search for a place.
   */
  stepBack() {
    const { tab, dialog, ore, spot, finding, selected } = this.planner.state;
    if (this.isDragging && this.cancelDrag) {
      this.cancelDrag();
      return true;
    }
    if (tab !== 'map' || dialog || !this.frame) return false;
    if (selected) this.select(null);
    else if (ore && this.frame.ore) this.planner.setState({ ore: null });
    else if (spot !== null) {
      this.planner.setState({ spot: null });
      this.showWorld();
    } else if (finding) this.keepPlace();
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
    this.stopGliding();
    this.animation = requestAnimationFrame(() => {
      if (this.planner.state.tab === 'map') this.showHome();
    });
  }
  /** Goes to a place that someone else points at. */
  showPlace(at: Point) {
    this.stopGliding();
    this.animation = requestAnimationFrame(() => {
      if (!this.frame) return;
      const { view, middle, clamp } = this.frame;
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
  /** Opens the map of the plan from elsewhere. */
  show() {
    this.planner.showTab('map');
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
      const { finding, site: from } = planner.state;
      const onPin = !finding && (e.target as Element).closest('[data-pin=mine], [data-over=mine]');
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
        carry(keepOnMap({ x: pin.from.x + dx / view.k, y: pin.from.y + dy / view.k }));
        planner.setState({ mapView: view, tip: null });
      } else planner.setState({ mapView: { ...view, x: view.x + dx, y: view.y + dy }, mapBusy: true, tip: null });
    };

    const carry = (to: Point) => {
      planner.setState({ site: { ...planner.state.site!, ...to } });
    };
    const cancel = () => {
      const back = pin!.from;
      pin = null;
      this.cancelDrag = null;
      this.isDragging = false;
      pointers.clear();
      planner.setState({ site: { ...planner.state.site!, x: back.x, y: back.y } });
    };
    const dropPin = () => {
      const dropped = pin;
      pin = null;
      this.cancelDrag = null;
      let site: Point | null = planner.state.site;
      if (!dropped || !moved || !site) return;
      const isLost = isAtSea(site);
      if (isLost) {
        const { x, y } = nearestLand(site);
        site = { x: Math.round(x), y: Math.round(y) };
        carry(site);
      }
      dropped.finish();
      // For the others, it would go back to the old place until this is saved.
      if (planner.store.shared) planner.flush();
      if (isLost) planner.say('Moved to the nearest land.');
      const { k } = viewNow();
      const at = { x: site.x * k, y: site.y * k };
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
      if (!this.frame?.looking || (e.target as Element).closest('button')) return;
      const p = pointerIn(element, e);
      const view = viewNow();
      planner.setState({ mapView: view });
      const at = keepOnMap({ x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k });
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
