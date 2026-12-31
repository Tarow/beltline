const focus = (n: HTMLElement) => n.focus({ preventScroll: true });
/** Long enough for a change to be on screen. */
const AFTER_REDRAW_MS = 60;

/** Moves the keyboard focus along as panels open and close. The refs are for the elements that can take it. */
export class FocusKeeper {
  private root: HTMLElement | null = null;
  /** What had the focus before a panel opened. */
  private origin: Element | null = null;
  private wantPanel = false;
  private wantInput = false;
  /** What had the focus last. */
  private last: Element | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private rescueTimer: ReturnType<typeof setTimeout> | undefined;

  attach(root: HTMLElement | null) {
    this.root?.removeEventListener('focusin', this.remember);
    this.root = root;
    root?.addEventListener('focusin', this.remember);
  }
  private readonly remember = (e: FocusEvent) => (this.last = e.target as Element);

  /** After every change. If it took away what had the focus, and nobody has said what comes next, the page finds something. */
  follow() {
    if (!this.last) return;
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      if (this.last?.isConnected && !this.last.matches(':disabled')) return;
      this.last = null;
      this.fallBack();
    }, AFTER_REDRAW_MS);
  }

  /** Before a panel opens that takes the focus. With 'input', a field inside it takes it instead. */
  enter(target: 'panel' | 'input' = 'panel') {
    this.origin = document.activeElement;
    this.move(target);
  }
  /** Like `enter`, from one panel to the next. */
  move(target: 'panel' | 'input' = 'panel') {
    this.wantPanel = target === 'panel';
    this.wantInput = target === 'input';
  }
  /** Before the details open, or show another part. From one part to the next, what opened the first one is what to go back to. */
  enterDetails() {
    if (this.origin && document.activeElement?.closest('aside')) this.move();
    else this.enter();
  }
  /** After a panel has closed. */
  leave() {
    const origin = this.origin;
    this.origin = null;
    if (!(origin instanceof HTMLElement)) {
      this.fallBack('.page-name');
      return;
    }
    setTimeout(() => {
      if (origin.isConnected) focus(origin);
      // It went away together with the panel.
      else this.fallBack('.page-name');
    }, 0);
  }

  readonly panelRef = (n: HTMLElement | null) => {
    if (!n || !this.wantPanel) return;
    this.wantPanel = false;
    focus(n);
  };
  readonly inputRef = (n: HTMLInputElement | null) => {
    if (!n || !this.wantInput) return;
    this.wantInput = false;
    focus(n);
    n.select();
  };

  /**
   * When the button that was pressed disappears, another element takes the focus instead of the page: the open panel by default,
   * always an open dialog, and the name of the page if there is nothing else.
   */
  rescue(selector?: string) {
    clearTimeout(this.rescueTimer);
    this.rescueTimer = setTimeout(() => {
      this.rescueTimer = undefined;
      if (!this.root) return;
      const active = document.activeElement;
      const isLost = !active || active === document.body || (active as HTMLButtonElement).disabled;
      if (!isLost) return;
      const find = (s: string) => this.root!.querySelector<HTMLElement>(s);
      const target = find('[role=dialog]') ?? find(selector ?? 'aside') ?? find('.page-name');
      if (target) focus(target);
    }, AFTER_REDRAW_MS);
  }
  /** Unless a better place is already known. */
  private fallBack(selector?: string) {
    if (!this.rescueTimer) this.rescue(selector);
  }
}

/** Keeps Tab inside a dialog, or whatever else is on top of the page. */
export const trapFocus = (e: KeyboardEvent) => {
  if (e.key !== 'Tab') return;
  const dialog = e.currentTarget as HTMLElement;
  const stops = [...dialog.querySelectorAll<HTMLElement>(':is(button, input, select, summary):not(:disabled)')];
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (e.shiftKey && (e.target === first || !stops.includes(e.target as HTMLElement))) {
    e.preventDefault();
    last?.focus();
  } else if (!e.shiftKey && e.target === last) {
    e.preventDefault();
    first?.focus();
  }
};
