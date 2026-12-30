import { ALTERNATES, itemName } from '../core/catalog';
import type { Recipe } from '../types';

const SORTED = ALTERNATES.slice().sort(
  (a, b) => itemName(a.item).localeCompare(itemName(b.item)) || a.name.localeCompare(b.name),
);

/** The alternate recipes with these words in their name or their item. Commas separate several searches. */
export function findRecipes(query: string): Recipe[] {
  const searches = query
    .toLowerCase()
    .split(',')
    // People may type the name as the game shows it.
    .map((text) => text.trim().replace(/^alternate:?\s*/, ''))
    .filter(Boolean)
    .map((text) => text.split(/\s+/));
  if (!searches.length) return SORTED;
  return SORTED.filter((r) => {
    const text = `${r.name} ${itemName(r.item)}`.toLowerCase();
    return searches.some((words) => words.every((w) => text.includes(w)));
  });
}
