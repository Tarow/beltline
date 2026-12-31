import type { Planner } from '../planner/Planner';

/** How it goes with the server of a group. Null for the plans of this browser. */
export function describeConnection({ sharing }: Planner) {
  if (!sharing?.open) return null;
  switch (sharing.open.connection) {
    case 'online':
      return { isBad: false, text: 'Connected' };
    case 'connecting':
      return { isBad: false, text: 'Not connected. Changes are sent later.' };
    case 'refused':
      return {
        isBad: true,
        text: 'These plans were deleted, or their invite link was replaced. Ask for a new link. Changes only stay here until then.',
      };
    case 'outdated':
      return { isBad: true, text: 'The app has been updated. Load the page again to see what the others do.' };
    case 'full':
      return {
        isBad: true,
        text: 'Too large for the server. New changes only stay here. Remove something, or leave with a copy.',
      };
  }
}
