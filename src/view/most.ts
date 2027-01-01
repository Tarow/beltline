import { itemName, POWER } from '../core/catalog';
import { joinNames } from '../core/format';
import { scaleToSupply, type ScaleResult } from '../core/optimizer';
import { recipesFor } from '../plan/recipesFor';
import type { Planner } from '../planner/Planner';
import type { Rates, Target } from '../types';
import { createContext, type ViewContext } from './context';
import { freeFor } from './draft';

const exact = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 5 });

/** The most of these products that can be made from what there is. Null if none of them uses any of it. */
export function mostFor({ planner, state, imports }: ViewContext, goals: Target[], have: Rates): ScaleResult | null {
  if (!Object.keys(have).length) return null;
  const { preset, speed, owned, rec } = state;
  const recipeNames = Object.entries(rec).map(([id, r]) => [id, r?.name]);
  return planner.cache.get(['scale', goals, have, imports, preset, speed, owned, recipeNames], () =>
    scaleToSupply({
      goals,
      have,
      imports,
      maxClock: speed,
      recipesFor: (targets) => recipesFor(state, targets, owned),
      adaptive: preset === 'machines' || preset === 'ore',
    }),
  );
}

/** "320 Steel Pipe /min. Iron Ore runs out first." */
export function describeMost({ to, by }: ScaleResult) {
  if (!to) return `There isn't enough ${by ? itemName(by) : 'material'} to make anything.`;
  const isPower = (g: Target) => g.id === POWER;
  const names = [...to.filter(isPower), ...to.filter((g) => !isPower(g))].map(
    (g) => `${exact(g.rate)} ${isPower(g) ? 'MW' : itemName(g.id)}`,
  );
  return `${joinNames(names)}${to.every(isPower) ? '' : ' /min'}.${by ? ` ${itemName(by)} runs out first.` : ''}`;
}

/**
 * What the nodes and the suppliers give, up to the limits, next to what the plan takes of it. Without a node, there is as
 * much as the plan needs.
 */
function offeredBy(ctx: ViewContext) {
  const { nodeUse, limited, supplies, nodes, state } = ctx;
  return [
    ...nodeUse.needs.flatMap(({ id, rate }) =>
      nodeUse.output[id] ? [{ id, rate: nodeUse.output[id], need: rate }] : [],
    ),
    ...limited.flatMap((id) => (supplies[id] ? [{ id, rate: freeFor(ctx, id), need: nodes[id].brought }] : [])),
  ].map((o) => ({ ...o, rate: Math.min(o.rate, state.have[o.id] ?? Infinity) }));
}

/** Makes as much as the nodes and suppliers allow. They are not kept as limits, because they can change later. */
export function makeMost(planner: Planner) {
  const ctx = createContext(planner, planner.derive());
  const { state, targets } = ctx;
  const offered = Object.fromEntries(offeredBy(ctx).map(({ id, rate }) => [id, rate]));
  const result = mostFor(ctx, targets, { ...state.have, ...offered });
  if (!result) return;
  const { to } = result;
  if (!to) {
    planner.say(describeMost(result));
    return;
  }
  planner.change({ goals: state.goals.map((g, i) => ({ ...g, text: String(to[i].rate) })) });
  planner.say(describeMost(result), { label: 'Undo', run: () => planner.undo() });
  planner.focus.rescue('.add-goal');
}

/** Null if there is just what the plan takes. Amounts have two decimals, so they are rarely used up to the last bit. */
export function buildMost(ctx: ViewContext) {
  const { planner, state, targets } = ctx;
  if (state.shared) return null;
  const offered = offeredBy(ctx);
  if (!offered.length) return null;
  const covered = Math.min(...offered.map((o) => o.rate / o.need));
  return targets.every((t) => t.rate * Math.abs(covered - 1) >= 0.01) ? () => makeMost(planner) : null;
}
