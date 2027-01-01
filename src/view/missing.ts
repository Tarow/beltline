import type { ViewContext } from './context';

/** For an address that leads nowhere. The main navigation leads on from there. */
export const buildMissing = ({ planner }: ViewContext) => ({
  text: planner.sharing
    ? 'Deleted, or in another browser. Shared worlds need the invite link.'
    : 'Deleted, or in another browser.',
});
