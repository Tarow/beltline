import type { ItemId, Point } from '../types';
import type { Planner } from './Planner';

export const MAX_PERSON_NAME = 24;

/** What the others see of someone who has the same group open. It is never stored. */
export interface Presence {
  /** Nobody is told about plans from a link. */
  isAway: boolean;
  /** The plan that is open. Null for the list of them. */
  plan: string | null;
  /** The map is on screen, and not a list or the flowchart. */
  onMap: boolean;
  /** The part whose details are open. */
  part: ItemId | null;
  /** Where the factory of that plan is, while it is being dragged. */
  carried: Point | null;
  /** Where on the map the pointer is, in metres. */
  pointer: Point | null;
}
/** Someone else in the group. */
export interface Colleague extends Presence {
  id: string;
  name: string;
  /** Which of the colors, starting at 0. */
  color: number;
}

const rounded = ({ x, y }: Point): Point => ({ x: Math.round(x), y: Math.round(y) });

const NOWHERE: Presence = { isAway: false, plan: null, onMap: false, part: null, carried: null, pointer: null };

/** What the others may see of what is on screen here. */
export function presenceOf({ state, isOnMap, map }: Planner): Presence {
  const { page, shared, open, site, planId } = state;
  if (shared || (page && page !== 'plans')) return { ...NOWHERE, isAway: true };
  if (page) return NOWHERE;
  return {
    isAway: false,
    plan: planId,
    onMap: isOnMap,
    part: open,
    carried: site && map.isDragging && map.isCarrying ? rounded(site) : null,
    pointer: map.pointer && rounded(map.pointer),
  };
}
