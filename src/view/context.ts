import { hasKey, isRaw, itemIcon, itemName, POWER, sourceLabel } from '../core/catalog';
import { ceilHundredths, countOf, formatAmount, nounFor } from '../core/format';
import { isBroughtIn, TINY } from '../core/solver';
import type { ItemId, PlanNode, Production, Rates } from '../types';
import { BELT_SPEEDS, PIPE_SPEEDS } from '../data/buildCosts';
import { isFluid } from '../core/catalog';
import { layoutChart, type ChartLayout } from '../chart/layout';
import { NARROW_WIDTH, type Derived, type Planner } from '../planner/Planner';
import type { Supply } from '../planner/PlanNetwork';
import { NOTICEABLE } from '../plan/flows';
import type { Tab } from '../planner/state';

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
  /** The part to highlight, with everything it connects to. */
  focus: ItemId | null;
  /** What uses each part, the largest amount first. */
  uses: Record<ItemId, { id: ItemId; rate: number }[]>;
  /** Parts that come from another plan. */
  supplies: Record<ItemId, Supply>;
  /** Raw materials the plan takes itself. */
  raws: ItemId[];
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
    focus: known(state.hover) ?? open,
    uses,
    supplies,
    raws: order.filter(
      (id) => isRaw(id) && !nodes[id].made && nodes[id].rate > TINY && !isBroughtIn(derived.imports, id),
    ),
    limits: planner.limits(),
  };
}

/** How much more of a raw material the plan needs than there is. */
export const overLimit = ({ raws, limits, nodes }: ViewContext, id: ItemId) => {
  if (!raws.includes(id) || limits[id] === undefined) return 0;
  const over = nodes[id].rate - limits[id];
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
export const machinesText = (made: Production) => {
  const { need, count, recipe } = made;
  if (!isPlain(made)) return countOf(count, recipe.machine);
  const amount = need < 1 ? ceilHundredths(need) : Math.ceil(need * 10 - 1e-6) / 10;
  return `${formatAmount(amount)} ${nounFor(amount, recipe.machine)}`;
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
