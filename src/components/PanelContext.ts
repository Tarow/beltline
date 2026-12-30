import { createContext } from 'preact';
import type { FocusKeeper } from '../planner/FocusKeeper';

interface PanelActions {
  focus: Pick<FocusKeeper, 'panelRef' | 'inputRef'>;
  /** Closes the panel that is open. */
  close: () => void;
}

/** What every panel and dialog needs, so that it doesn't have to be handed down each time. */
export const PanelContext = createContext<PanelActions>({
  focus: { panelRef: () => {}, inputRef: () => {} },
  close: () => {},
});
