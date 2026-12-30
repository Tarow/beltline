import type { ViewContext } from './context';

/** For an address that leads nowhere. The main navigation leads on from there. */
export const buildMissing = ({ planner }: ViewContext) => ({
  text: planner.sharing
    ? 'It was deleted, or it is in another browser. For shared plans you need the invite link.'
    : 'It was deleted, or it is in another browser.',
});
