import { hasKey, isFluid, isRaw, itemIcon, itemName, POWER, sourceLabel } from '../core/catalog';
import { ceilHundredths, countOf, formatAmount, nounFor } from '../core/format';
import { isBroughtIn, TINY } from '../core/solver';
import type { ItemId, PlanNode, Production, Rates, Solution } from '../types';
import { BELT_SPEEDS, PIPE_SPEEDS } from '../data/buildCosts';
import { layoutChart, type ChartLayout } from '../chart/layout';
import type { Before, Derived, Planner } from '../planner/Planner';
import type { Supply } from '../planner/PlanNetwork';
import { NOTICEABLE } from '../plan/flows';
import { NARROW_WIDTH, type Tab } from '../planner/state';

/** Wide enough for the details to sit beside the chart. */
const DETAILS_BESIDE_WIDTH = 1180;
export const RATE_COLOR = { good: 'var(--good)', bad: 'var(--accentInk)', quiet: 'var(--soft)' };

/** What the view models share: the plan as it is worked out, and what the screen has room for. */
export interface ViewContext extends Derived {
  planner: Planner;
  state: Planner['state'];
  nodes: Record<ItemId, PlanNode>;
  layout: ChartLayout;
  width: number;
  height: number;
  narrow: boolean;
  detailsBeside: boolean;
  dark: boolean;
  tab: Tab;
  /** The part whose details are open. */
  open: ItemId | null;
  /** On the map, the raw material whose nodes stand out. */
  ore: ItemId | null;
  /** The part to highlight, with everything it connects to. */
  focus: ItemId | null;
  /** What uses each part, the largest amount first. */
  uses: Record<ItemId, { id: ItemId; rate: number }[]>;
  /** Parts that come from another plan. */
  supplies: Record<ItemId, Supply>;
  /** Raw materials the plan takes itself. */
  raws: ItemId[];
  /** What can be limited: the raw materials, and everything that is only imported. */
  limited: ItemId[];
  limits: Rates;
}

export function createContext(planner: Planner, derived: Derived): ViewContext {
  const state = planner.shown;
  const { solution } = derived;
  const { nodes, order } = solution;
  const width = state.width || 1440;
  const narrow = width < NARROW_WIDTH;
  const { tab } = planner;
  const known = (id: ItemId | null) => (id && hasKey(nodes, id) ? id : null);
  const open = state.page ? null : known(state.open);
  const ore = open ?? state.ore;

  const uses: ViewContext['uses'] = {};
  const supplies: ViewContext['supplies'] = {};
  order.forEach((id) => {
    uses[id] = order
      .filter((k) => nodes[k].ins[id])
      .map((k) => ({ id: k, rate: nodes[k].ins[id] }))
      .sort((a, b) => b.rate - a.rate);
    const supply = nodes[id].brought > TINY && planner.network.supply(id);
    if (supply) supplies[id] = supply;
  });
  const shape = order.map((id) => [id, Object.keys(nodes[id].ins), nodes[id].from.map((m) => m.id), nodes[id].goal]);
  const isImported = (id: ItemId) => isBroughtIn(derived.imports, id) && nodes[id].brought > TINY;
  const raws = order.filter((id) => isRaw(id) && !nodes[id].made && nodes[id].rate > TINY && !isImported(id));
  return {
    ...derived,
    planner,
    state,
    nodes,
    layout: planner.cache.get(['layout', shape], () => layoutChart(order, nodes)),
    width,
    height: state.height || 900,
    narrow,
    detailsBeside: width >= DETAILS_BESIDE_WIDTH,
    // Planner listens for changes of this.
    dark: state.dark ?? window.matchMedia('(prefers-color-scheme: dark)').matches,
    tab,
    open,
    ore: planner.isOnMap && derived.nodeUse.needs.some((n) => n.id === ore) ? ore : null,
    focus: known(state.hover) ?? open,
    uses,
    supplies,
    raws,
    limited: [...raws, ...order.filter(isImported)],
    limits: planner.limits(),
  };
}

/** How much more of a raw material or an import the plan needs than there is. */
export const overLimit = ({ limited, limits, nodes }: ViewContext, id: ItemId) => {
  if (!limited.includes(id) || limits[id] === undefined) return 0;
  const over = ownRate(nodes[id]) - limits[id];
  return over > NOTICEABLE ? over : 0;
};
/** "12 short" for a part there isn't enough of, or an empty text. */
export const shortageText = (ctx: ViewContext, id: ItemId) => {
  const short = ctx.supplies[id]?.short || overLimit(ctx, id);
  return short ? `${formatAmount(short)} short` : '';
};
/** "From Steel works", or where else it comes from. */
export const originText = (ctx: ViewContext, id: ItemId) => {
  const node = ctx.nodes[id];
  if (ctx.supplies[id]) return `From ${ctx.supplies[id].name}`;
  return sourceLabel(id, node.brought > TINY && (!!node.made || !isPartlyIn(ctx, node)));
};
/** How much is made or mined here, or comes in if nothing is. By-products from other steps aren't part of it. */
export const ownRate = (node: PlanNode) => (node.rate > TINY ? node.rate : node.brought);
/** How much comes from the ground or from other factories. Raw materials can be dug up here and come in as well. */
export const inputRate = ({ nodes }: Solution, id: ItemId) => {
  const node = nodes[id];
  if (!node) return 0;
  return node.made ? node.brought : Math.max(0, node.want - node.from.reduce((sum, { q }) => sum + q, 0));
};
/** Whether some of it comes in, and the rest is made or mined here. */
export const isPartlyIn = ({ imports }: ViewContext, node: PlanNode) =>
  node.brought > TINY && node.rate > TINY && !isBroughtIn(imports, node.id);

/** How many belts or pipes of the best kind the player has it takes, if one isn't enough. */
export const lanesText = ({ state: { gear } }: Pick<ViewContext, 'state'>, id: ItemId, rate: number) => {
  if (id === POWER) return '';
  const fluid = isFluid(id);
  const capacity = fluid ? PIPE_SPEEDS[gear.pipe - 1] : BELT_SPEEDS[gear.belt - 1];
  const lanes = capacity ? Math.ceil(rate / capacity - 1e-6) : 1;
  return lanes > 1 ? `${lanes} ${fluid ? 'pipes' : 'belts'}` : '';
};

export const percent = (fraction: number) => `${formatAmount(fraction * 100)}%`;
/** Whether a step runs on as many machines as it needs at 100%, so nobody has picked a number or a speed for it. */
export const isPlain = ({ need, count }: Production) => count === Math.max(1, Math.ceil(need - 1e-9));
/** "9.3 Constructors", rounded up so that it is never too few. How to spread that over machines is up to the player. */
export const machinesText = (made: Production) =>
  isPlain(made)
    ? `${machinesNumber(made)} ${nounFor(machineAmount(made), made.recipe.machine)}`
    : countOf(made.count, made.recipe.machine);
const machineAmount = ({ need }: Production) => (need < 1 ? ceilHundredths(need) : Math.ceil(need * 10 - 1e-6) / 10);
const machinesNumber = (made: Production) => formatAmount(isPlain(made) ? machineAmount(made) : made.count);
/** "3 → 6 Refineries" for a step that a draft changes, or just how it is. */
export const changedMachinesText = (ctx: ViewContext, id: ItemId, text: string) => {
  const made = ctx.nodes[id].made!;
  if (!ctx.before) return text;
  const was = ctx.before.solution.nodes[id]?.made;
  if (was && was.recipe !== made.recipe) return text;
  const number = was ? machinesNumber(was) : '0';
  return number === machinesNumber(made) ? text : `${number} → ${text}`;
};
/** What a draft changes: how it was, or an empty text if it is still the same. */
export const wasText = (ctx: ViewContext, now: string, was: (before: Before) => string) => {
  const text = ctx.before ? was(ctx.before) : now;
  return text === now ? '' : text;
};
/** The same with the speed, if someone has set it: "4 Constructors at 221%". */
export const pacedText = (made: Production) => machinesText(made) + (isPlain(made) ? '' : ` at ${percent(made.clock)}`);
/** The unit as it is said. What is seen has "/min". */
export const unitOf = (id: ItemId) => (id === POWER ? 'MW' : 'a minute');
/** "180/min", or "4,000 MW". */
export const rateText = (id: ItemId, rate: number) => `${formatAmount(rate)}${id === POWER ? ' MW' : '/min'}`;
/** "10 Motor", or "4,000 MW". */
export const amountText = (id: ItemId, rate: number) => `${formatAmount(rate)} ${id === POWER ? 'MW' : itemName(id)}`;
/** Picture and name, for lists of parts. */
export const label = (id: ItemId) => ({ icon: itemIcon(id), name: itemName(id) });
export const wholeAmount = (n: number) => formatAmount(Math.round(n));
