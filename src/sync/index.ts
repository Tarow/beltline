import type { Planner } from '../planner/Planner';
import { browserStorage } from '../store/Store';
import { SyncSharing } from './SyncSharing';

/** Everything the app needs to share plans. Only the build with a server loads this. */
export async function openSharing() {
  const sharing = new SyncSharing(browserStorage());
  const trouble = await sharing.resume();
  return {
    sharing,
    /** For once the app is there to say it. */
    report: (planner: Planner) => {
      if (trouble) planner.say(trouble);
    },
  };
}
