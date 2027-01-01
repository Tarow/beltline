import { decode, LINK_TOKEN } from '../plan/shareCode';
import { INDEX_KEY, worldKey } from '../store/WorldIndex';
import { clearLink, INVITE_TOKEN } from './address';
import type { Planner } from './Planner';
import { CLOSED_DIALOG, NARROW_WIDTH } from './state';
import { followSight } from './viewport';

/** A second click on what has just moved is usually meant for what was there before. */
const HASTY_MS = 450;

/** The browser window around the app: its size, scrolling, keys, links in the address, and other tabs. */
export class AppWindow {
  private root: HTMLElement | null = null;
  private detach: (() => void) | null = null;
  private openedLink = false;
  private ignoreClicksUntil = 0;
  /** The page or tab, and the plan, that was on screen last. */
  private viewBefore = '';
  /** How far each view was scrolled. */
  private readonly scrolled = new Map<string, number>();

  constructor(private readonly planner: Planner) {}

  ignoreClicks() {
    this.ignoreClicksUntil = Date.now() + HASTY_MS;
  }

  /** On a small screen all views scroll as one. */
  private get scroller() {
    return this.planner.isNarrow ? this.root : (this.root?.querySelector('.page, .list-page') ?? null);
  }
  /** Another view starts at its top, also where it takes the same place. */
  startAtTop() {
    const { page, planId } = this.planner.state;
    const view = [page ?? this.planner.tab, this.planner.isPlanOpen ? planId : ''].join();
    if (view !== this.viewBefore) this.scrollTo(0);
    this.viewBefore = view;
  }
  /** Leaves the view that was just opened as far down as it was last time. */
  scrollBack() {
    const top = this.scrolled.get(this.viewBefore);
    if (top) requestAnimationFrame(() => this.scrollTo(top));
  }
  scrollTo(top: number) {
    if (this.scroller) this.scroller.scrollTop = top;
  }

  /** For the element that holds the whole app. */
  readonly rootRef = (root: HTMLElement | null) => {
    this.detach?.();
    this.detach = null;
    this.root = root;
    this.planner.focus.attach(root);
    if (root) this.detach = this.listen(root);
    else this.planner.flush();
  };

  private listen(root: HTMLElement) {
    const listeners = new AbortController();
    const { signal } = listeners;
    this.planner.router.start(signal);
    window.addEventListener('keydown', this.onKeyDown, { signal });
    window.addEventListener('pagehide', this.saveBeforeLeaving, { signal });
    window.addEventListener('hashchange', () => void this.openLink(), { signal });
    window.addEventListener('storage', this.followOtherTab, { signal });
    window.addEventListener('click', this.dropHastyClick, { signal, capture: true });
    const rememberScroll = ({ target }: Event) => {
      if (target instanceof Element && target === this.scroller) this.scrolled.set(this.viewBefore, target.scrollTop);
    };
    root.addEventListener('scroll', rememberScroll, { signal, capture: true, passive: true });
    followSight(root, signal);
    /** What the header leaves. */
    const screen = root.querySelector('.screen');
    const header = root.querySelector<HTMLElement>('.page-header');
    const measure = () => {
      if (header) root.style.setProperty('--header', `${header.offsetHeight}px`);
      const { clientWidth: width } = root;
      // On a small screen, what is below the header scrolls with it.
      const height = (width < NARROW_WIDTH ? root : (screen ?? root)).clientHeight;
      if (width && (width !== this.planner.state.width || height !== this.planner.state.height))
        this.planner.setState({ width, height });
    };
    window
      .matchMedia('(prefers-color-scheme: dark)')
      .addEventListener('change', () => this.planner.setState({}), { signal });
    const resize = new ResizeObserver(measure);
    resize.observe(root);
    if (screen) resize.observe(screen);
    if (header) resize.observe(header);
    measure();
    if (!this.openedLink) {
      this.openedLink = true;
      if (!this.planner.router.open()) void this.openLink();
      this.planner.router.sync();
      void this.planner.backup.resume();
    }
    return () => {
      listeners.abort();
      resize.disconnect();
    };
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (!this.planner.map.stepBack()) this.planner.close();
      return;
    }
    const isTyping = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    if (!(e.ctrlKey || e.metaKey) || isTyping || this.planner.state.dialog || !this.planner.isPlanOpen) return;
    const key = e.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    e.preventDefault();
    if (key === 'y' || e.shiftKey) this.planner.redo();
    else this.planner.undo();
  };

  private readonly saveBeforeLeaving = () => this.planner.saveAll();

  private readonly dropHastyClick = (e: MouseEvent) => {
    if (Date.now() >= this.ignoreClicksUntil) return;
    e.stopPropagation();
    e.preventDefault();
  };

  /** Opens a shared plan or an invite from the address, when the page loads or when the address changes later. */
  private readonly openLink = async () => {
    if (this.planner.group && this.planner.sharing?.isInvite(location.hash)) {
      const invite = location.hash;
      clearLink(INVITE_TOKEN);
      const arrive = this.planner.router.hold();
      await this.planner.group.join(invite);
      arrive();
      return;
    }
    if (!location.hash.includes(LINK_TOKEN)) return;
    const arrive = this.planner.router.hold();
    try {
      const shared = await decode(location.hash);
      if (!('plan' in shared)) throw new Error('No plan in this link');
      this.planner.visit(shared.plan);
    } catch {
      clearLink();
      this.planner.setState({
        ...CLOSED_DIALOG,
        dialog: 'open',
        openError: 'Damaged or incomplete link. Copy it again.',
      });
    }
    arrive();
  };

  /** Keeps up with changes made in another tab. */
  private readonly followOtherTab = (e: StorageEvent) => {
    const { planner } = this;
    if (e.key === INDEX_KEY) planner.worlds.follow();
    if (e.key === INDEX_KEY || e.key === worldKey(planner.worlds.open.id)) planner.followStore();
  };
}
