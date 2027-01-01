import type { ItemId, Point } from '../types';
import type { Planner } from './Planner';

/** What other devices see of one that has the same group open. It is never stored. */
export interface Presence {
  /** Nobody is told about plans from a link. */
  isAway: boolean;
  /** The plan that is open. Null for all of them. */
  plan: string | null;
  onMap: boolean;
  /** The part whose details are open. */
  part: ItemId | null;
  /** Where the factory of that plan is, while it is being dragged. */
  carried: Point | null;
  /** Where on the map the pointer is, in metres. */
  pointer: Point | null;
}
/** Another device in the group. Nobody has a name, because one person can have several. */
export interface Colleague extends Presence {
  id: string;
  /** Which of the colors, starting at 0. */
  color: number;
}

const rounded = ({ x, y }: Point): Point => ({ x: Math.round(x), y: Math.round(y) });

const NOWHERE: Presence = { isAway: false, plan: null, onMap: false, part: null, carried: null, pointer: null };

/** What the others may see of what is on screen here. */
export function presenceOf({ state, isOnMap, isPlanOpen, map }: Planner): Presence {
  const { page, shared, open, site, planId } = state;
  if (shared || page === 'settings' || page === 'missing') return { ...NOWHERE, isAway: true };
  if (page === 'plans') return NOWHERE;
  return {
    isAway: false,
    plan: isPlanOpen ? planId : null,
    onMap: isOnMap,
    part: isPlanOpen ? open : null,
    carried: site && map.isDragging && map.isCarrying ? rounded(site) : null,
    pointer: map.pointer && rounded(map.pointer),
  };
}
