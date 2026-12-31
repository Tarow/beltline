import { ALTERNATES, itemName } from '../../core/catalog';
import { formatAmount, nounFor } from '../../core/format';
import { findRecipes } from '../../planner/findRecipes';
import type { Savings } from '../../planner/state';
import type { Recipe } from '../../types';
import { label, wholeAmount, type ViewContext } from '../context';

/** The alternate recipes the player has unlocked. */
export function buildRecipeBook({ planner, state, nodes }: ViewContext) {
  const { owned, bookQuery, bookSwitched, page } = state;
  const { comparison } = planner;
  const found = findRecipes(bookQuery);
  const scope = page ? 'your plans' : 'this plan';
  const compared = new Set(comparison.recipes);
  const set = (recipes: Recipe[], value: number, bookSwitched = false) =>
    planner.change({ owned: { ...owned, ...Object.fromEntries(recipes.map((r) => [r.name, value])) }, bookSwitched });
  const undoAll = () => {
    planner.undo();
    planner.setState({ bookSwitched: false });
  };
  const row = (r: Recipe) => ({
    icon: label(r.item).icon,
    item: itemName(r.item),
    name: r.name,
    isOn: !!owned[r.name],
    saves: compared.has(r) ? describeSavings(comparison.savingsOf(r), scope) : null,
    toggle: () => set([r], owned[r.name] ? 0 : 1),
  });
  return {
    count: `${ALTERNATES.filter((r) => owned[r.name]).length} of ${ALTERNATES.length} unlocked`,
    scope,
    query: bookQuery,
    search: (text: string) => planner.setState({ bookQuery: text }),
    allOn: () => set(found, 1, true),
    allOff: () => set(found, 0, true),
    undoAll: bookSwitched ? undoAll : null,
    groups: (page
      ? [{ name: 'All recipes', items: found.map(row) }]
      : [
          { name: 'For this plan', items: found.filter((r) => nodes[r.item]).map(row) },
          { name: 'For everything else', items: found.filter((r) => !nodes[r.item]).map(row) },
        ]
    ).filter((g) => g.items.length),
  };
}

function describeSavings(savings: Savings | undefined, scope: string) {
  if (!savings) return { text: 'Working it out...', helps: false };
  const { machines, ore, cost, plans } = savings;
  if (!plans) return { text: `No help for ${scope} yet`, helps: false };
  const lessOre = `${wholeAmount(ore)} less raw a minute`;
  const fewer = `Up to ${formatAmount(machines)} fewer ${nounFor(machines, 'machine')}`;
  const text =
    machines > 0
      ? fewer + (ore > 0 ? `, or ${lessOre}` : '')
      : lessOre + (cost > 0 ? `, but ${cost} more ${nounFor(cost, 'machine')}` : '');
  return { text, helps: true };
}
