import { CATEGORIES, categoryOf, DEFAULT_RECIPE, itemName } from '../../core/catalog';
import type { ItemId } from '../../types';
import { firstGoal } from '../../plan/content';
import { label, type ViewContext } from '../context';

/** For picking a product, for this plan or for a new one. */
export function buildPicker(ctx: ViewContext) {
  const { planner, state } = ctx;
  const { goals, picking } = state;
  const isNewPlan = picking === 'new';
  const used = isNewPlan ? [] : goals.map((g) => g.id);
  const current = isNewPlan ? undefined : used[picking];
  const pick = (id: ItemId) => {
    if (isNewPlan) {
      planner.library.start(id);
      planner.close();
      return;
    }
    if (id !== current) {
      const next = goals.slice();
      next[picking] = firstGoal(id);
      // Another product makes for another chart. One more leaves the cards where they are.
      planner.change({ goals: next, ...(current ? { pos: {} } : {}) });
    }
    planner.setState({ open: null, hover: null, view: null });
    planner.close();
  };
  const ids = Object.keys(DEFAULT_RECIPE).filter((id) => id === current || !used.includes(id));
  const title = isNewPlan ? 'First product of the new plan' : current ? 'Change product' : 'Add a product';
  return buildSearch(ctx, title, ids, pick);
}

function buildSearch({ planner, state }: ViewContext, title: string, ids: ItemId[], pick: (id: ItemId) => void) {
  // "10 motors" is as good as "motor".
  const typed = state.query
    .trim()
    .toLowerCase()
    .replace(/^\d+\s+/, '');
  const isKnown = ids.some((id) => itemName(id).toLowerCase().includes(typed));
  const query = isKnown ? typed : typed.replace(/s$/, '');
  const startsWithQuery = (name: string) => Number(name.toLowerCase().startsWith(query));
  const products = ids
    .filter((id) => itemName(id).toLowerCase().includes(query))
    .map((id) => ({ ...label(id), category: categoryOf(id), pick: () => pick(id) }))
    .sort((a, b) => startsWithQuery(b.name) - startsWithQuery(a.name) || a.name.localeCompare(b.name));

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
    emptyText: products.length ? '' : `Nothing called "${state.query}". Try part of the name, such as frame.`,
  };
}
