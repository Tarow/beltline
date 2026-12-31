import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { Icon } from './Icon';

interface MenuProps {
  label: string;
  choices: { name: string; run: () => void }[];
  /** What is on the button. Three dots without it. */
  children?: ComponentChildren;
}

/** A button that unfolds a few more. Escape, a click elsewhere or leaving it with Tab fold it again. */
export function Menu({ label, choices, children }: MenuProps) {
  const [isOpen, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLSpanElement>(null);
  const [isUp, setUp] = useState(false);
  useLayoutEffect(() => {
    if (!list.current) return setUp(false);
    // Something may cover its end, such as the bar at the bottom of a phone.
    const { left, bottom } = list.current.getBoundingClientRect();
    if (!list.current.contains(document.elementFromPoint(left + 20, bottom - 8))) setUp(true);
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
        class={`ghost ${children ? 'menu-button' : 'icon-button'}`}
        ref={opener}
        onClick={() => setOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-label={label}
        title={label}
      >
        {children ?? <Icon name="more" />}
      </button>
      {isOpen && (
        <span class={`menu-list float ${isUp ? 'is-up' : ''}`} ref={list} role="group" aria-label={label}>
          {choices.map((choice) => (
            <button
              key={choice.name}
              type="button"
              class="ghost clip"
              onClick={() => {
                close();
                choice.run();
              }}
            >
              {choice.name}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
