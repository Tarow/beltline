export const textOf = (e: Event) => (e.currentTarget as HTMLInputElement).value;

export const onKey = (key: string, act: (e: KeyboardEvent) => void) => (e: KeyboardEvent) => {
  if (e.key === key) act(e);
};

const ARROWS: Partial<Record<string, [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
/** Calls `move` with the direction of an arrow key. */
export const onArrowKey = (move: (dx: number, dy: number) => void) => (e: KeyboardEvent) => {
  const direction = ARROWS[e.key];
  if (!direction) return;
  e.preventDefault();
  move(...direction);
};

/** Only for focus that came from the keyboard. A click focuses too, but there the pointer is already in place. */
export const onKeyboardFocus = (act: (e: FocusEvent) => void) => (e: FocusEvent) => {
  if ((e.currentTarget as HTMLElement).matches(':focus-visible')) act(e);
};
