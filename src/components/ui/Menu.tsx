import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './Icon';

interface MenuChoice {
  name: string;
  run: () => void;
  note?: string;
  /** For one of several, of which one is on. */
  isOn?: boolean;
  /** Begins another group. */
  isApart?: boolean;
}
interface MenuProps {
  label: string;
  choices: MenuChoice[];
  /** What is on the button. Three dots without it. */
  children?: ComponentChildren;
}

/** Between the menu and its button, and at least between the menu and the edge. */
const GAP = 4;
const EDGE = 6;

/** The part of the page around a button that nothing covers, such as the bar at the bottom of a phone. */
const seenPart = (element: HTMLElement) => {
  let frame: HTMLElement | null = element.parentElement;
  while (frame && getComputedStyle(frame).overflowY === 'visible') frame = frame.parentElement;
  if (!frame) return { top: 0, bottom: window.innerHeight };
  const { top, bottom } = frame.getBoundingClientRect();
  const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(frame);
  return {
    top: top + (parseFloat(scrollPaddingTop) || 0),
    bottom: bottom - (parseFloat(scrollPaddingBottom) || 0),
  };
};

/** A button that unfolds a few more. Escape, a click elsewhere or leaving it with Tab fold it again. */
export function Menu({ label, choices, children }: MenuProps) {
  const [isOpen, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<{ top: string; maxHeight: string }>();
  // Below the button, or above it, or next to it where neither has the room.
  useLayoutEffect(() => {
    const { offsetParent, offsetHeight: height } = list.current ?? {};
    if (!offsetParent || !height || !opener.current) return setPlace(undefined);
    const button = opener.current.getBoundingClientRect();
    const seen = seenPart(opener.current);
    const lowest = seen.bottom - EDGE - height;
    const below = button.bottom + GAP;
    const above = button.top - GAP - height;
    const top = below <= lowest ? below : above >= seen.top + EDGE ? above : Math.max(lowest, seen.top + EDGE);
    setPlace({
      top: `${top - offsetParent.getBoundingClientRect().top}px`,
      maxHeight: `${seen.bottom - seen.top - 2 * EDGE}px`,
    });
  }, [isOpen]);
  useEffect(() => {
    if (!isOpen) return;
    const closeOutside = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [isOpen]);
  const close = () => {
    opener.current?.focus();
    setOpen(false);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!isOpen || e.key !== 'Escape') return;
    e.stopPropagation();
    close();
  };
  return (
    <span class="menu" ref={box} onKeyDown={onKeyDown}>
      <button
        type="button"
        class={children ? 'filled menu-button' : 'ghost icon-button'}
        ref={opener}
        onClick={() => setOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-label={label}
        title={label}
      >
        {children ?? <Icon name="more" />}
      </button>
      {isOpen && (
        <span class="menu-list float" ref={list} role="group" aria-label={label} style={place}>
          {choices.map((choice, i) => (
            <button
              key={`${i} ${choice.name}`}
              type="button"
              class={`ghost ${choice.isApart ? 'is-apart' : ''}`}
              aria-pressed={choice.isOn}
              onClick={() => {
                close();
                choice.run();
              }}
            >
              <span class="clip">{choice.name}</span>
              {choice.note && <span class="soft small">{choice.note}</span>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
