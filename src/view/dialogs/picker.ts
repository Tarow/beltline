import { CATEGORIES, categoryOf, itemName } from '../../core/catalog';
import { joinNames, parseAmount } from '../../core/format';
import { NODES } from '../../data/world';
import type { ItemId } from '../../types';
import { firstGoal, PRODUCTS } from '../../plan/content';
import { nodeItemsOf } from '../../plan/nodeUse';
import { label, type ViewContext } from '../context';
import { makeMost } from '../most';

/** For picking a product, for this plan or for a new one. */
export function buildPicker(ctx: ViewContext, picking = ctx.state.picking) {
  const { planner, state } = ctx;
  const { goals } = state;
  const isNewPlan = picking === 'new';
  const used = isNewPlan ? [] : goals.map((g) => g.id);
  const current = isNewPlan ? undefined : used[picking];
  const picked = isNewPlan && state.newAt ? state.picked.filter((i) => !(i in ctx.owners)) : [];
  const ores = [...new Set(picked.map((i) => NODES[i].item))];
  const pick = (id: ItemId, amount?: number) => {
    if (isNewPlan) {
      planner.library.start(id, amount, state.newAt, picked);
      planner.close();
      if (picked.length && !amount) makeMost(planner);
      return;
    }
    if (id !== current) {
      const next = goals.slice();
      next[picking] = firstGoal(id, amount);
      // Another product makes for another chart. One more leaves the cards where they are.
      planner.change({ goals: next, ...(current ? { pos: {} } : {}) });
    }
    planner.setState({ open: null, hover: null, view: null });
    planner.close();
  };
  const ids = PRODUCTS.filter((id) => id === current || !used.includes(id));
  const newTitle = state.newAt ? 'What to make here' : 'First product of the new plan';
  const title = isNewPlan ? newTitle : current ? 'Change product' : 'Add a product';
  return buildSearch(ctx, title, ids, pick, used, ores);
}

type Product = ReturnType<typeof label> & { id: ItemId; category: (typeof CATEGORIES)[number]; pick: () => void };

const byCategory = (products: Product[]) =>
  CATEGORIES.map((name) => ({ name, items: products.filter((p) => p.category === name) }));

/** By what they take of the ores that were selected for a new factory. */
function byOres(products: Product[], ores: ItemId[]) {
  const names = joinNames(ores.map(itemName));
  const all = { name: `Uses ${names}`, items: [] as Product[] };
  const some = { name: 'Uses only some of the nodes', items: [] as Product[] };
  const none = { name: ores.length > 1 ? 'Uses none of the nodes' : `Doesn't use ${names}`, items: [] as Product[] };
  products.forEach((p) => {
    const needed = nodeItemsOf(p.id);
    const count = ores.filter((ore) => needed.includes(ore)).length;
    (count === ores.length ? all : count ? some : none).items.push(p);
  });
  return [all, some, none];
}

function buildSearch(
  { planner, state }: ViewContext,
  title: string,
  ids: ItemId[],
  pick: (id: ItemId, amount?: number) => void,
  used: ItemId[],
  ores: ItemId[],
) {
  // "10 motors" is a motor, and how many.
  const [, amount = '', typed] = /^(?:([\d.,'’\s]+)\s+)?(.*)$/.exec(state.query.trim().toLowerCase())!;
  const isKnown = ids.some((id) => itemName(id).toLowerCase().includes(typed));
  const query = isKnown ? typed : typed.replace(/s$/, '');
  const startsWithQuery = (name: string) => Number(name.toLowerCase().startsWith(query));
  const products = ids
    .filter((id) => itemName(id).toLowerCase().includes(query))
    .map((id): Product => ({ ...label(id), id, category: categoryOf(id), pick: () => pick(id, parseAmount(amount)) }))
    .sort((a, b) => startsWithQuery(b.name) - startsWithQuery(a.name) || a.name.localeCompare(b.name));

  const groupsOf = () => {
    const categories = byCategory(products);
    if (ores.length) return byOres(query ? products : categories.flatMap((c) => c.items), ores);
    return query ? [{ name: `${products.length} found`, items: products }] : categories;
  };
  const groups = groupsOf().filter((g) => g.items.length);

  const known = used.find((id) => itemName(id).toLowerCase().includes(query));
  const describeNothing = () =>
    known ? `${itemName(known)} is already in this plan.` : `Nothing matches "${state.query}"`;

  return {
    title,
    query: state.query,
    search: (text: string) => planner.setState({ query: text }),
    pickFirst: () => groups[0]?.items[0].pick(),
    groups,
    emptyText: products.length ? '' : describeNothing(),
  };
}
