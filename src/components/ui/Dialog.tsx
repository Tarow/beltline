import type { ComponentChildren } from 'preact';
import { useContext, useRef } from 'preact/hooks';
import { trapFocus } from '../../planner/FocusKeeper';
import { PanelContext } from '../PanelContext';
import { IconButton } from './IconButton';

interface DialogProps {
  title: string;
  /** Widest it gets, in pixels. */
  width: number;
  /** A line below the title. */
  intro?: ComponentChildren;
  /** Takes the place of the title bar. */
  header?: ComponentChildren;
  /** Scrolls as a whole. Without it, only parts inside scroll. */
  scrolls?: boolean;
  children: ComponentChildren;
}

/** A panel over the app. Escape, the cross and a click next to it close it. */
export function Dialog({ title, width, intro, header, scrolls = false, children }: DialogProps) {
  const { focus, close } = useContext(PanelContext);
  // Text that is selected up to the edge and beyond ends in a click here too.
  const isPressed = useRef(false);
  return (
    <div
      class="backdrop"
      onPointerDown={(e) => (isPressed.current = e.target === e.currentTarget)}
      onClick={() => isPressed.current && close()}
    >
      <div
        class={`dialog float appears ${scrolls ? 'scrolls' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={focus.panelRef}
        tabIndex={-1}
        style={{ width: `${width}px` }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={trapFocus}
      >
        {header ?? (
          <div class="dialog-header">
            <div>
              <h2>{title}</h2>
              {intro && <p class="soft">{intro}</p>}
            </div>
            <DialogClose />
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function DialogClose() {
  const { close } = useContext(PanelContext);
  return <IconButton icon="cross" label="Close" class="dialog-close" onClick={close} />;
}
