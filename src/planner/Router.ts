import type { Planner } from './Planner';
import { readRoute, withoutPart, writeRoute, type Route } from './routes';

/** Longer than a browser takes to go back by one. */
const GOING_BACK_MS = 1000;

/** What is remembered with an entry of the browser's history. */
interface Entry {
  /** The view, without what is open on top of it. */
  base: string;
  /** How many things are open on top: the details of a part, and a dialog. */
  depth: number;
  /** Going back from here lands on the same view only as long as the depth stays above this. */
  floor: number;
  hasTask: boolean;
}

/**
 * Keeps the address and what is on screen the same, both ways. Every view has its own entry in the browser's history, and
 * so has whatever is open on top of it, so that going back closes that first.
 */
export class Router {
  private isOn = false;
  private isQueued = false;
  /** The app is where it should be, and the browser is still on its way there. */
  private isGoingBack = false;
  /** A view is on its way to the screen, so the address already is ahead of it. */
  private opening: symbol | null = null;
  /** The view comes from the address, so it takes the place of what is there. */
  private isArriving = false;
  /** The address that belongs to what is on screen. */
  private shown = '';
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly planner: Planner) {}

  start(signal: AbortSignal) {
    this.isOn = true;
    window.addEventListener('popstate', this.follow, { signal });
    signal.addEventListener('abort', () => {
      this.isOn = false;
      this.isGoingBack = false;
      clearTimeout(this.timer);
    });
  }

  /** Opens the view in the address. False if there is none. */
  open(): boolean {
    const route = readRoute(location.hash);
    if (route) void this.go(route, true);
    return !!route;
  }
  /** Goes to another view, from which the browser can go back. */
  visit(route: Route) {
    return this.go(route, false);
  }

  /** Leaves the address alone until the result is called, or something else is opened. */
  hold() {
    const opening = (this.opening = Symbol('open'));
    return () => {
      if (this.opening !== opening) return false;
      this.opening = null;
      this.sync();
      return true;
    };
  }

  private async go(route: Route, isArriving: boolean) {
    const { planner } = this;
    const arrive = this.hold();
    planner.dismiss();
    const isThere = !('world' in route) || planner.worlds.isOpen(route.world) || (await planner.worlds.go(route.world));
    if (!arrive()) return;
    this.isArriving = isArriving;
    if (isThere) planner.goTo(route, isArriving);
    else planner.openPage('missing');
    // The list of plans is something to come back to, whichever way.
    if (isArriving || route.at === 'plans') planner.window.scrollBack();
  }

  /** After a change of the state. Several in one go are one step in the history. */
  sync() {
    if (!this.isOn || this.isQueued) return;
    this.isQueued = true;
    queueMicrotask(() => {
      this.isQueued = false;
      if (!this.isOn || this.opening || this.isGoingBack) return;
      try {
        this.write();
      } catch {
        /* Not allowed inside another page. The app works without. */
      }
    });
  }

  private get entry(): Entry {
    const kept = (history.state as { entry?: Entry } | null)?.entry;
    const base = withoutPart(location.hash);
    if (kept?.base === base) return kept;
    const depth = location.hash === base ? 0 : 1;
    return { base, depth, floor: depth, hasTask: false };
  }

  private write() {
    const { planner, entry, isArriving } = this;
    this.isArriving = false;
    const { route, hasTask } = planner;
    document.title = planner.pageTitle;
    // A plan from a link keeps the link, and what isn't there keeps its address.
    const address = route && route.at !== 'missing' ? writeRoute(route) : location.hash;
    const base = withoutPart(address);
    const depth = Number(address !== base) + Number(hasTask);
    const put = (how: 'pushState' | 'replaceState', floor: number) =>
      history[how]({ entry: { base, depth, floor, hasTask } satisfies Entry }, '', address || location.pathname);

    if (base !== entry.base) {
      const before = readRoute(entry.base);
      // A tab that nobody picked comes from the window, which became wider or narrower.
      const isKept = !before
        ? planner.isLink(entry.base)
        : this.isSamePlan(before, route)
          ? !!planner.state.tab
          : planner.has(before);
      put(
        isKept && !entry.hasTask && !isArriving && !this.isRenamed(before, route) ? 'pushState' : 'replaceState',
        depth,
      );
    } else if (depth > entry.depth) put('pushState', entry.floor);
    else if (depth < entry.depth) {
      const steps = entry.depth - Math.max(depth, entry.floor);
      if (steps) this.goBack(steps);
      else put('replaceState', depth);
    } else if (address !== location.hash) put('replaceState', entry.floor);
    this.shown = address;
  }
  private isSamePlan(before: Route, now: Route | null) {
    return (
      now?.at === 'plan' && before.at === 'plan' && now.id === before.id && this.planner.worlds.isOpen(before.world)
    );
  }
  /** The same view under another address, because its world has just been shared. */
  private isRenamed(before: Route | null, now: Route | null) {
    if (!before || !now || !('world' in now) || !('world' in before) || now.world === before.world) return false;
    return this.planner.worlds.isOpen(before.world) && before.at === now.at;
  }

  private goBack(steps: number) {
    this.isGoingBack = true;
    history.go(-steps);
    this.timer = setTimeout(this.arrive, GOING_BACK_MS);
  }
  private readonly arrive = () => {
    clearTimeout(this.timer);
    this.isGoingBack = false;
    this.sync();
  };

  /** Someone went back or forward, or typed another address. */
  private readonly follow = () => {
    if (this.isGoingBack) {
      this.arrive();
      return;
    }
    const { planner } = this;
    const { hash } = location;
    const route = readRoute(hash);
    const now = planner.route;
    if (now ? writeRoute(now) === hash : hash === this.shown) {
      this.opening = null;
      planner.dismiss();
      this.sync();
    } else if (route) void this.go(route, true);
    // The planner opens these once it hears that the address has changed.
    else if (planner.isLink(hash)) this.hold();
  };
}
