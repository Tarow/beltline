import { beltColor } from '../chart/colors';
import { DEFAULT_RECIPE, isRaw, itemIcon, machineIcon, RECIPES_BY_ITEM, sourceLabel } from '../core/catalog';
import { ceilHundredths, formatAmount, nounFor } from '../core/format';
import { isBroughtIn, solve, TINY } from '../core/solver';
import type { ItemId, PlanNode, Rates, Recipe } from '../types';
import { NOTICEABLE } from '../game/flows';
import { isPlain, label, lanesText, machinesText, percent, RATE_COLOR, type ViewContext } from './context';
import { generatorsFor } from './fuel';
import { minedText } from './mining';
import { buildSuppliers, visitFactory } from './suppliers';
import { isBuilt, standing, stepText, toggleBuilt } from './progress';

const barWidth = (part: number, whole: number) => Math.max(3, Math.round((part / whole) * 100));

/** The panel about one part. */
export function buildDetails(ctx: ViewContext, id: ItemId) {
  const { planner, state, nodes } = ctx;
  const node = nodes[id];
  const { made } = node;
  const isMainSource = node.rate > TINY;
  const total = node.want + node.spare;
  const goTo = (item: ItemId) => () => {
    planner.setState({ open: item, hover: null });
    planner.focus.rescue();
  };

  const describeSource = () => {
    const supply = planner.network.supply(id);
    if (node.made && node.brought > TINY) return `a minute, and ${formatAmount(node.brought)} brought in`;
    if (supply) return `a minute, from ${supply.name}`;
    if (made) return 'a minute';
    return isMainSource ? `a minute, ${sourceLabel(id, ctx.imports).toLowerCase()}` : 'a minute, all from other steps';
  };
  const builtText = () => {
    if (isBuilt(ctx, node)) return 'Built';
    return standing(ctx, node).machines ? `${stepText(ctx, node)}, mark as done` : 'Mark as built';
  };
  // Raw materials are dug up for the plan itself, unless a factory in the save has some to spare.
  const canCome = isRaw(id) ? planner.supply.candidates(id).some((f) => f.running) : !!RECIPES_BY_ITEM[id];
  const canBring = !!state.bring[id] || (!node.goal && canCome && isMainSource);
  const recipes = buildRecipes(ctx, id);

  return {
    ...label(id),
    rate: formatAmount(isMainSource ? node.rate : total),
    source: describeSource(),
    supplier: canBring
      ? {
          name: 'Bring in from elsewhere',
          isOn: !!state.bring[id],
          toggle: () => planner.supply.toggle(id, node.rate),
        }
      : null,
    suppliers: state.bring[id] ? buildSuppliers(ctx, id, node.brought) : null,
    portion: state.bring[id]
      ? {
          text: state.typing?.field === `bring:${id}` ? state.typing.text : formatAmount(state.partly[id] ?? node.want),
          note: made
            ? `The other ${formatAmount(node.rate)} are made here`
            : 'All of it. Bring in less to make the rest here.',
          type: (text: string) => planner.supply.typePortion(id, text),
          commit: () => planner.supply.commitPortion(id, node.want),
        }
      : null,
    machines: buildMachines(ctx, node, recipes.length > 1),
    generators: generatorsFor(ctx, id),
    recipes,
    recipeTitle:
      recipes.length > 1 ? `${recipes.length} ${isRaw(id) ? 'ways to get it' : 'recipes'}` : 'Only one recipe exists',
    hasRecipes: recipes.length > 1 || !!made,
    byproducts: Object.entries(node.by).map(([k, rate]) => {
      const { spare = 0, want = 0 } = nodes[k] ?? {};
      const note = !spare ? 'Used in this plan' : spare > want ? 'Left over' : 'Partly used';
      return { ...label(k), amount: formatAmount(rate), note, open: goTo(k) };
    }),
    makers: node.from.map((m) => ({ ...label(m.id), amount: formatAmount(m.q), open: goTo(m.id) })),
    uses: buildUses(ctx, node, goTo),
    customers: buildCustomers(ctx, id),
    built: made ? { text: builtText(), isOn: isBuilt(ctx, node), toggle: () => toggleBuilt(ctx, id) } : null,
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
  if (spare) {
    const share = barWidth(spare, want + spare);
    const leftOver = {
      icon: itemIcon(id),
      name: 'Left over',
      amount: formatAmount(spare),
      lanes: '',
      color: 'var(--accent)',
    };
    rows.push({ ...leftOver, share, open: () => {} });
  }
  const sum = uses.reduce((a, u) => a + u.rate, 0);
  const lanes = uses.length > 1 && lanesText(ctx, id, sum);
  return { rows, total: lanes ? `${lanes} in total` : '' };
}

/** The other plans that take this part from here. */
function buildCustomers({ planner, state }: ViewContext, id: ItemId) {
  const { network, supply } = planner;
  const here = state.shared ? undefined : network.find(state.planId);
  const takers = here ? network.takers(id, here.id) : [];
  if (!here || !takers.length) return null;
  const short = network.shortage(here, id);
  const isShort = short > NOTICEABLE;
  return {
    title: 'Sent to other plans',
    rows: takers.map(({ factory, rate }) => ({
      icon: itemIcon(factory.products[0] ?? id),
      name: factory.name,
      amount: formatAmount(rate),
      open: () => visitFactory(planner, factory.id, id),
    })),
    note: isShort
      ? `${formatAmount(short)} a minute too few`
      : -short < NOTICEABLE
        ? 'All of it used'
        : `${formatAmount(-short)} a minute left`,
    color: isShort ? RATE_COLOR.bad : RATE_COLOR.good,
    raise: isShort
      ? { text: `Make ${formatAmount(ceilHundredths(short))} more a minute`, run: () => supply.makeMore(id, short) }
      : null,
  };
}

/** The machines that make it, and how fast they run. */
function buildMachines({ planner, state, mining }: ViewContext, { id, made }: PlanNode, hasChoice: boolean) {
  if (!made) {
    if (!isRaw(id) || !hasChoice) return null;
    const mined = mining.items.find((m) => m.id === id);
    return {
      icon: itemIcon(id),
      title: sourceLabel(id, {}),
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
    power: `${formatAmount(power)} MW${count > 1 ? ' together' : ''}`,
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
  const pace = { ...state.pace };
  delete pace[id];
  const result = isOn ? solution : solve(targets, { ...recipes, [id]: recipe }, ctx.imports, pace, state.speed);
  const machines = result.machines - solution.machines;
  const ore = result.ore - solution.ore;
  const isStuck = result.loops;
  const isLocked = !!recipe?.alt && !state.owned[recipe.name];
  // Some parts only have an alternate recipe, and that is used either way.
  const isExtra = isLocked && recipe !== DEFAULT_RECIPE[id];

  const describeEffect = () => {
    if (isOn) return 'In use';
    if (isStuck) return 'Loops back on itself here';
    const effects = [
      machines && compare(machines, nounFor(Math.abs(machines), 'machine'), 'fewer'),
      Math.abs(ore) >= 0.5 && compare(Math.round(ore), 'raw', 'less'),
    ];
    return effects.filter(Boolean).join(', ') || 'Same machines and raw';
  };
  const partsOf = (parts: Rates) =>
    Object.entries(parts).map(([k, q]) => ({ ...label(k), amount: formatAmount((q * rate) / recipe!.out) }));

  return {
    name: recipe?.name ?? sourceLabel(id, {}),
    machine: recipe?.machine ?? '',
    isOn,
    isStuck,
    isLocked,
    isExtra,
    isBetter: !isOn && !isStuck && machines < 0,
    effect: describeEffect(),
    inputs: recipe ? partsOf(recipe.ins) : [],
    byproducts: recipe ? partsOf(recipe.by) : [],
    pick: () => {
      if (isOn || isStuck) return;
      const rec = { ...recipes, [id]: recipe };
      if (!recipe) delete rec[id];
      planner.change({ rec, preset: 'custom', pace });
    },
    unlock:
      isOn && isLocked && !state.shared
        ? () => {
            planner.change({ owned: { ...state.owned, [recipe.name]: 1 } });
            planner.focus.rescue();
            planner.say(`${recipe.name} is unlocked for all plans.`);
          }
        : null,
  };
}
