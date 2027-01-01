import { itemName, POWER } from '../core/catalog';
import { joinNames } from '../core/format';
import { materialsOf, scaleToSupply, type ScaleResult } from '../core/optimizer';
import { recipesFor } from '../plan/recipesFor';
import type { Planner } from '../planner/Planner';
import type { Rates, Target } from '../types';
import { createContext, ownRate, type ViewContext } from './context';
import { freeFor } from './draft';

const exact = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 5 });

/** The most of these products that can be made from what there is. Null if none of them uses any of it. */
function mostFor({ planner, state, imports }: ViewContext, goals: Target[], have: Rates): ScaleResult | null {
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

/** "320 Steel Pipe /min. Iron Ore runs out first, then Coal." */
export function describeMost({ to, by }: ScaleResult) {
  if (!to) return `There isn't enough ${by.length ? itemName(by[0]) : 'material'} to make anything.`;
  const isPower = (g: Target) => g.id === POWER;
  const names = [...to.filter(isPower), ...to.filter((g) => !isPower(g))].map(
    (g) => `${exact(g.rate)} ${isPower(g) ? 'MW' : itemName(g.id)}`,
  );
  const [first, ...others] = by.map(itemName);
  const then = others.length ? `, then ${joinNames(others)}` : '';
  return `${joinNames(names)}${to.every(isPower) ? '' : ' /min'}.${first ? ` ${first} runs out first${then}.` : ''}`;
}

/**
 * What the plan can have of each material, and what it takes of it: from nodes and suppliers, and never more than its
 * limit. Without any of these, there is as much as the plan needs.
 */
function offeredBy(ctx: ViewContext) {
  const { nodeUse, limited, limits, supplies, nodes } = ctx;
  return [...new Set([...nodeUse.needs.map((n) => n.id), ...limited])].flatMap((id) => {
    const source = supplies[id] ? freeFor(ctx, id) : nodeUse.output[id] || Infinity;
    const rate = Math.min(source, limits[id] ?? Infinity);
    return rate < Infinity ? [{ id, rate, need: ownRate(nodes[id]) }] : [];
  });
}

/** The mix of products that amounts were last scaled from, so that scaling again starts there and not from rounded amounts. */
const scaledFrom = new WeakMap<Planner, { goals: string; targets: Target[] }>();

/** The most that the nodes, the suppliers and the limits allow. */
export function findMost(ctx: ViewContext) {
  const { planner, state, targets, limits } = ctx;
  const last = scaledFrom.get(planner);
  const start = last?.goals === JSON.stringify(state.goals) ? last.targets : targets;
  const have = { ...limits, ...Object.fromEntries(offeredBy(ctx).map(({ id, rate }) => [id, rate])) };
  return { start, have, find: () => mostFor(ctx, start, have) };
}

/** Makes as much as there is enough for. What the nodes give is not kept as a limit, because they can change later. */
export function makeMost(planner: Planner) {
  const { state, ...rest } = createContext(planner, planner.derive());
  const { start, find } = findMost({ state, ...rest });
  const result = find();
  if (!result) return;
  const { to } = result;
  if (!to) {
    planner.say(describeMost(result));
    return;
  }
  const goals = state.goals.map((g, i) => ({ ...g, text: String(to[i].rate) }));
  scaledFrom.set(planner, { goals: JSON.stringify(goals), targets: start });
  planner.change({ goals });
  planner.focus.rescue('.add-goal');
}

/**
 * Null for a plan that nothing holds back. It can't run if there is just what the plan takes. Amounts have two decimals, so
 * that is rarely used up to the last bit.
 */
export function buildMost(ctx: ViewContext) {
  const { planner, state, targets, supplies, limits, limited, recipes, imports } = ctx;
  const hasLimits = Object.keys(limits).length > 0;
  if (state.shared || !(state.site || hasLimits || Object.keys(supplies).length)) return null;
  const offered = offeredBy(ctx);
  const ids = offered.map((o) => o.id);
  const uses = planner.cache.latest('materials of products', [targets, recipes, imports, state.speed, ids.join()], () =>
    targets.map((t) => ({ rate: t.rate, ids: materialsOf(t, ids, recipes, imports, state.speed) })),
  );
  const isUsedUp = ({ id, rate, need }: (typeof offered)[number]) =>
    uses.some((u) => u.ids.includes(id) && u.rate * Math.abs(rate / need - 1) < 0.01);
  const usedUp = offered.filter(isUsedUp).map((o) => o.id);
  const isShort = offered.some((o) => o.rate < o.need && !usedUp.includes(o.id));
  const canGrow = uses.some((u) => u.ids.length && !u.ids.some((id) => usedUp.includes(id)));
  // A limit can also be for something that only a larger amount takes.
  const isOpen = offered.length ? isShort || canGrow : Object.keys(limits).some((id) => !limited.includes(id));
  const names = usedUp.map(itemName);
  return {
    run: isOpen ? () => makeMost(planner) : null,
    /** Why there is no more. */
    usedUp: isOpen || !names.length ? '' : `Out of ${names.length > 1 ? `${names.length} items` : names[0]}`,
    title:
      isOpen || !names.length ? 'As much as the nodes, other factories and limits allow' : `Out of ${joinNames(names)}`,
  };
}
