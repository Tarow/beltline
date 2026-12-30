import type { Planner } from '../planner/Planner';

/** How it goes with the server of a group. Null for the plans of this browser. */
export function describeConnection({ sharing }: Planner) {
  if (!sharing?.open) return null;
  switch (sharing.open.connection) {
    case 'online':
      return { isBad: false, text: 'Shared. Everyone sees your changes right away.' };
    case 'connecting':
      return { isBad: false, text: 'Not connected. Your changes are kept here and sent later.' };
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
        text: 'These plans have become too large for the server. Your latest changes only stay here. Remove something, or leave with a copy to keep them.',
      };
  }
}
