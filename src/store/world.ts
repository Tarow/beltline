import type { SavedPlan } from '../plan/content';
import type { Unlocked } from '../types';
import type { Gear } from './gear';

/** What belongs to one playthrough of the game. */
export interface WorldContent {
  plans: SavedPlan[];
  owned: Unlocked;
  gear: Gear;
}
/** Where a world is kept: in this browser, or on a server as well. The app reads and writes both the same way. */
export interface WorldPlans {
  read: () => WorldContent;
  write: (content: WorldContent) => void;
}
