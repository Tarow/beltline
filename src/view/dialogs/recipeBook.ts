import { ALTERNATES, itemName } from '../../core/catalog';
import { formatAmount, nounFor } from '../../core/format';
import { findRecipes } from '../../planner/findRecipes';
import type { Savings } from '../../planner/state';
import type { Recipe } from '../../types';
import { label, wholeAmount, type ViewContext } from '../context';

/** The alternate recipes the player has unlocked. */
export function buildRecipeBook({ planner, state, nodes }: ViewContext) {
  const { owned, bookQuery } = state;
  const { comparison } = planner;
  const found = findRecipes(bookQuery);
  const compared = new Set(comparison.recipes);
  const row = (r: Recipe) => ({
    icon: label(r.item).icon,
    item: itemName(r.item),
    name: r.name,
    isOn: !!owned[r.name],
    saves: compared.has(r) ? describeSavings(comparison.savingsOf(r)) : null,
    toggle: () => planner.change({ owned: { ...owned, [r.name]: owned[r.name] ? 0 : 1 } }),
  });
  return {
    count: `${ALTERNATES.filter((r) => owned[r.name]).length} of ${ALTERNATES.length} unlocked`,
    query: bookQuery,
    search: (text: string) => planner.setState({ bookQuery: text }),
    allOn: () => planner.change({ owned: Object.fromEntries(ALTERNATES.map((r) => [r.name, 1])) }),
    allOff: () => planner.change({ owned: {} }),
    groups: (state.page
      ? [{ name: 'All recipes', items: found.map(row) }]
      : [
          { name: 'For this plan', items: found.filter((r) => nodes[r.item]).map(row) },
          { name: 'For everything else', items: found.filter((r) => !nodes[r.item]).map(row) },
        ]
    ).filter((g) => g.items.length),
  };
}

function describeSavings(savings: Savings | undefined) {
  if (!savings) return { text: 'Working it out...', helps: false };
  const { machines, ore, cost, plans } = savings;
  if (!plans) return { text: 'No help for your plans yet', helps: false };
  const lessOre = `${wholeAmount(ore)} less raw a minute`;
  const fewer = `Up to ${formatAmount(machines)} fewer ${nounFor(machines, 'machine')}`;
  const text =
    machines > 0
      ? fewer + (ore > 0 ? `, or ${lessOre}` : '')
      : lessOre + (cost > 0 ? `, but ${cost} more ${nounFor(cost, 'machine')}` : '');
  return { text, helps: true };
}
