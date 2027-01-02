import { beltColor } from '../chart/colors';
import {
  DEFAULT_RECIPE,
  isLocked,
  isRaw,
  itemIcon,
  lockedIn,
  machineIcon,
  POWER,
  RECIPES_BY_ITEM,
  sourceLabel,
} from '../core/catalog';
import { formatAmount, nounFor } from '../core/format';
import { isBroughtIn, solve, TINY } from '../core/solver';
import { isProduct } from '../plan/content';
import { canMove } from '../plan/movePart';
import { paceWith, presetFor, swappedIn } from '../plan/recipesFor';
import type { ItemId, PlanNode, Rates, Recipe } from '../types';
import { NOTICEABLE } from '../plan/flows';
import {
  isPartlyIn,
  isPlain,
  label,
  lanesText,
  machinesText,
  percent,
  originText,
  ownRate,
  RATE_COLOR,
  type ViewContext,
} from './context';
import { minedText } from './mining';
import { buildSuppliers, visitFactory } from './suppliers';
import { isBuilt, stepOf, type Step } from '../plan/progress';
import { stepText, toggleBuilt } from './progress';

const barWidth = (part: number, whole: number) => Math.max(3, Math.round((part / whole) * 100));

/** The panel about one part. */
export function buildDetails(ctx: ViewContext, id: ItemId) {
  const { planner, state, nodes } = ctx;
  const node = nodes[id];
  const { made } = node;
  const own = ownRate(node);
  const isMainSource = own > TINY;
  const isPart = isPartlyIn(ctx, node);
  const need = Math.max(0, node.want - node.from.reduce((sum, { q }) => sum + q, 0));
  const goTo = (item: ItemId) => () => {
    planner.setState({ open: item, hover: null });
    planner.focus.rescue();
  };

  const describeSource = () => {
    const supply = planner.network.supply(id);
    if (isPart) return `, plus ${formatAmount(node.brought)} imported`;
    if (supply) return ` from ${supply.name}`;
    if (made) return '';
    return `, ${isMainSource ? originText(ctx, id).toLowerCase() : 'by-product'}`;
  };
  const step = stepOf(node);
  const builtText = (step: Step) => {
    if (isBuilt(state.built, step)) return 'Built';
    const left = stepText(state.built, step, '');
    return left ? `${left}, mark as done` : 'Mark as built';
  };
  const canBring = !!state.bring[id] || (!node.goal && isProduct(id) && isMainSource);
  const recipes = buildRecipes(ctx, id);

  return {
    ...label(id),
    rate: formatAmount(isMainSource ? own : node.want + node.spare),
    unit: id === POWER ? ' MW' : '/min',
    source: describeSource(),
    supplier: canBring
      ? {
          name: 'Import',
          isOn: !!state.bring[id],
          toggle: () => planner.supply.toggle(id),
        }
      : null,
    move: !state.shared && canMove(state, ctx.solution, id) ? () => planner.openDialog('move') : null,
    suppliers: state.bring[id] ? buildSuppliers(ctx, id, node.brought) : null,
    portion: state.bring[id]
      ? {
          text: state.typing?.field === `bring:${id}` ? state.typing.text : formatAmount(state.partly[id] ?? need),
          note: `${formatAmount(isPart ? node.rate : 0)} made here`,
          type: (text: string) => planner.supply.typePortion(id, text),
          commit: () => planner.supply.commitPortion(id, need),
        }
      : null,
    machines: buildMachines(ctx, node, recipes.length > 1),
    /** The way to the nodes, or to where they can be picked. */
    showNodes:
      !state.shared && !planner.isOnMap && ctx.nodeUse.needs.some((n) => n.id === id)
        ? () => planner.map.showNodes(id)
        : null,
    recipes,
    recipeTitle: id === POWER ? 'Fuel' : isRaw(id) ? 'Ways to get it' : 'Recipes',
    hasRecipes: recipes.length > 1 || !!made,
    byproducts: Object.entries(node.by).map(([k, rate]) => {
      const { spare = 0, want = 0 } = nodes[k] ?? {};
      const note = !spare ? 'Used in this plan' : spare > want ? 'Left over' : 'Partly used';
      return { ...label(k), amount: formatAmount(rate), note, open: goTo(k) };
    }),
    makers: node.from.map((m) => ({ ...label(m.id), amount: formatAmount(m.q), open: goTo(m.id) })),
    uses: buildUses(ctx, node, goTo),
    customers: buildCustomers(ctx, id),
    built: step && {
      text: builtText(step),
      isOn: isBuilt(state.built, step),
      toggle: () => toggleBuilt(ctx, step),
    },
  };
}

/** Where the part goes, as shares of all there is. */
function buildUses(ctx: ViewContext, node: PlanNode, goTo: (id: ItemId) => () => void) {
  const { id, want, spare } = node;
  const uses = ctx.uses[id];
  const rows = uses.map((u) => ({
    ...label(u.id),
    amount: formatAmount(u.rate),
    lanes: lanesText(ctx, id, u.rate),
    color: beltColor(id),
    share: barWidth(u.rate, want + spare),
    open: goTo(u.id),
  }));
  const sum = uses.reduce((a, u) => a + u.rate, 0);
  const addRest = (name: string, rate: number, color: string) => {
    if (rate <= NOTICEABLE) return;
    const share = barWidth(rate, want + spare);
    rows.push({ icon: itemIcon(id), name, amount: formatAmount(rate), lanes: '', color, share, open: () => {} });
  };
  if (rows.length || spare) addRest('Product of this plan', want - sum, beltColor(id));
  addRest('Left over', spare, 'var(--accent)');
  const lanes = uses.length > 1 && lanesText(ctx, id, sum);
  return { rows, total: lanes ? `${lanes} in total` : '' };
}

/** The factories that take this part from here. */
function buildCustomers({ planner, state }: ViewContext, id: ItemId) {
  const { network } = planner;
  const takers = network.takers(id, state.planId);
  if (!takers.length) return null;
  const short = network.flows().shortage(state.planId, id);
  const isShort = short > NOTICEABLE;
  return {
    title: 'Exports',
    rows: takers.map(({ factory, rate }) => ({
      icon: itemIcon(factory.products[0] ?? id),
      name: factory.name,
      amount: formatAmount(rate),
      open: () => visitFactory(planner, factory.id, id),
    })),
    note: isShort ? `${formatAmount(short)} short` : -short < NOTICEABLE ? 'All used' : `${formatAmount(-short)} left`,
    color: isShort ? RATE_COLOR.bad : RATE_COLOR.good,
  };
}

/** The machines that make it, and how fast they run. */
function buildMachines({ planner, state, mining }: ViewContext, { id, made }: PlanNode, hasChoice: boolean) {
  if (!made) {
    if (!isRaw(id) || !hasChoice) return null;
    const mined = mining.items.find((m) => m.id === id);
    return {
      icon: itemIcon(id),
      title: sourceLabel(id),
      clock: mined ? minedText(mined) : 'Nothing to build',
      power: mined && !mined.isEstimate ? `${formatAmount(mined.power)} MW` : '',
      count: null,
    };
  }
  const setCount = (count: number) => () => {
    const pace = { ...state.pace };
    if (count === made.base) delete pace[id];
    else pace[id] = made.need / count;
    planner.change({ pace });
    planner.focus.rescue();
  };
  const { count, shards, power, recipe } = made;
  return {
    icon: machineIcon(recipe.machine),
    title: machinesText(made),
    clock: `${isPlain(made) ? count : 'Each'} at ${percent(made.clock)}${shards ? `, ${shards} ${nounFor(shards, 'shard')}` : ''}`,
    power: recipe.power ? `${formatAmount(power)} MW` : '',
    count: { fewer: count > made.min ? setCount(count - 1) : null, more: setCount(count + 1) },
  };
}

/** Every way to get the item, each tried in the current plan. */
function buildRecipes(ctx: ViewContext, id: ItemId) {
  const node = ctx.nodes[id];
  if (node.rate <= TINY || isBroughtIn(ctx.imports, id)) return [];
  // The order never depends on what is picked, so nothing moves under the pointer.
  const isDefault = (r: Recipe) => Number(r === DEFAULT_RECIPE[id]);
  const recipes = (RECIPES_BY_ITEM[id] ?? [])
    .slice()
    .sort((a, b) => isDefault(b) - isDefault(a) || Number(a.alt) - Number(b.alt) || a.name.localeCompare(b.name));
  // Raw materials can also just be mined.
  return [...(isRaw(id) ? [null] : []), ...recipes].map((recipe) => buildRecipe(ctx, node, recipe));
}

const compare = (difference: number, unit: string, less: string) =>
  `${formatAmount(Math.abs(difference))} ${difference < 0 ? less : 'more'} ${unit}`;

function buildRecipe(ctx: ViewContext, { id, made, rate }: PlanNode, recipe: Recipe | null) {
  const { planner, state, targets, recipes, solution } = ctx;
  const isOn = recipe === (made?.recipe ?? null);
  const others = { ...recipes, [id]: recipe };
  const pace = paceWith(others, recipes, state.pace);
  const result = isOn ? solution : solve(targets, others, ctx.imports, pace, state.speed);
  const machines = result.machines - solution.machines;
  const ore = result.ore - solution.ore;
  const isStuck = result.loops;
  const isUnknown = isLocked(recipe, state.owned);
  const before = lockedIn(solution, state.owned);
  const needed = lockedIn(result, state.owned).find((k) => k !== id && !before.includes(k));
  // Some parts only have an alternate recipe, and that is used either way.
  const isExtra = isUnknown && recipe !== DEFAULT_RECIPE[id];

  const describeEffect = () => {
    if (isOn) return '';
    if (isStuck) return 'Would loop';
    if (needed) return `Needs ${result.nodes[needed].made!.recipe.name}`;
    const effects = [
      machines && compare(machines, nounFor(Math.abs(machines), 'machine'), 'fewer'),
      Math.abs(ore) >= 0.5 && compare(Math.round(ore), 'raw', 'less'),
    ];
    return effects.filter(Boolean).join(', ') || 'Same machines and raw';
  };
  const partsOf = (parts: Rates) =>
    Object.entries(parts).map(([k, q]) => ({ ...label(k), amount: formatAmount((q * rate) / recipe!.out) }));

  return {
    name: recipe?.name ?? sourceLabel(id),
    machine: recipe?.machine ?? '',
    isOn,
    isStuck,
    isLocked: isUnknown,
    isExtra,
    isBetter: !isOn && !isStuck && !needed && machines < 0,
    effect: describeEffect(),
    inputs: recipe ? partsOf(recipe.ins) : [],
    byproducts: recipe ? partsOf(recipe.by) : [],
    pick: () => {
      if (isOn || isStuck) return;
      if (id === POWER) {
        planner.change({ rec: swappedIn({ ...state.rec, [id]: recipe }), pace });
        return;
      }
      planner.change({ ...presetFor(state, swappedIn(others), targets, state.owned), pace });
    },
    unlock:
      isOn && recipe && isUnknown && !state.shared
        ? () => {
            const owned = { ...state.owned, [recipe.name]: 1 };
            // Only now can an automatic choice come to the same as what was picked.
            const choice = state.preset === 'custom' ? presetFor(state, state.rec, targets, owned) : {};
            planner.change({ owned, ...choice });
            planner.focus.rescue();
            planner.say(`${recipe.name} is unlocked for all plans.`);
          }
        : null,
  };
}
