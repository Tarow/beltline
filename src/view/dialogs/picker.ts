import { CATEGORIES, categoryOf, itemName } from '../../core/catalog';
import { parseAmount } from '../../core/format';
import type { ItemId } from '../../types';
import { firstGoal, PRODUCTS } from '../../plan/content';
import { label, type ViewContext } from '../context';
import { makeMost } from '../most';

/** For picking a product, for this plan or for a new one. */
export function buildPicker(ctx: ViewContext, picking = ctx.state.picking) {
  const { planner, state } = ctx;
  const { goals } = state;
  const isNewPlan = picking === 'new';
  const used = isNewPlan ? [] : goals.map((g) => g.id);
  const current = isNewPlan ? undefined : used[picking];
  const pick = (id: ItemId, amount?: number) => {
    if (isNewPlan) {
      const nodes = state.picked.filter((i) => !(i in ctx.owners));
      planner.library.start(id, amount, state.newAt, nodes);
      planner.close();
      if (nodes.length && !amount) makeMost(planner);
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
  return buildSearch(ctx, title, ids, pick, used);
}

function buildSearch(
  { planner, state }: ViewContext,
  title: string,
  ids: ItemId[],
  pick: (id: ItemId, amount?: number) => void,
  used: ItemId[],
) {
  // "10 motors" is a motor, and how many.
  const [, amount = '', typed] = /^(?:([\d.,'’\s]+)\s+)?(.*)$/.exec(state.query.trim().toLowerCase())!;
  const isKnown = ids.some((id) => itemName(id).toLowerCase().includes(typed));
  const query = isKnown ? typed : typed.replace(/s$/, '');
  const startsWithQuery = (name: string) => Number(name.toLowerCase().startsWith(query));
  const products = ids
    .filter((id) => itemName(id).toLowerCase().includes(query))
    .map((id) => ({ ...label(id), category: categoryOf(id), pick: () => pick(id, parseAmount(amount)) }))
    .sort((a, b) => startsWithQuery(b.name) - startsWithQuery(a.name) || a.name.localeCompare(b.name));

  const known = used.find((id) => itemName(id).toLowerCase().includes(query));
  const describeNothing = () =>
    known ? `${itemName(known)} is already in this plan.` : `Nothing matches "${state.query}"`;

  return {
    title,
    query: state.query,
    search: (text: string) => planner.setState({ query: text }),
    pickFirst: () => products[0]?.pick(),
    groups: query
      ? [{ name: `${products.length} found`, items: products }]
      : CATEGORIES.map((name) => ({ name: name, items: products.filter((p) => p.category === name) })).filter(
          (g) => g.items.length,
        ),
    emptyText: products.length ? '' : describeNothing(),
  };
}
