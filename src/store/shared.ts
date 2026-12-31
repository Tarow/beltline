import type { SavedPlan } from '../plan/content';
import type { Unlocked } from '../types';
import type { Gear } from './Store';

/** What everyone in a group has in common. Friends who play together unlocked the same things. */
export interface GroupContent {
  plans: SavedPlan[];
  owned: Unlocked;
  gear: Gear;
}
/** Plans that live on a server as well. The app reads and writes them like the ones in its own storage. */
export interface SharedPlans {
  read: () => GroupContent;
  write: (content: GroupContent) => void;
}
