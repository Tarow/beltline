import { TINY } from '../core/solver';
import type { ItemId } from '../types';
import { isPartlyIn, type ViewContext } from './context';

/** What the suppliers of a part have free for this plan. */
export const freeFor = ({ planner, state, supplies }: ViewContext, id: ItemId) =>
  (supplies[id]?.suppliers ?? []).reduce((sum, s) => sum + planner.network.flows().free(s.id, id, state.planId), 0);

/**
 * What the nodes of a material give with the miners as they are set, or what its suppliers have free if all of it comes
 * in. Never more than its limit. Infinity if nothing holds it back.
 */
export function ownAvailable(ctx: ViewContext, id: ItemId) {
  const { nodeUse, limits, supplies, nodes } = ctx;
  const mined = nodeUse.needs.some((n) => n.id === id) ? nodeUse.output[id] : 0;
  const source = supplies[id] && !isPartlyIn(ctx, nodes[id]) ? freeFor(ctx, id) : mined || Infinity;
  return Math.min(source, limits[id] ?? Infinity);
}

/** The same for what goes in, but not for imports: what those have depends on what other factories take. */
export const inputAvailable = (ctx: ViewContext, id: ItemId) =>
  ctx.nodes[id].brought > TINY ? Infinity : ownAvailable(ctx, id);
