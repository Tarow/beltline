import { describe, expect, test } from 'vitest';
import { ALTERNATES } from '../../src/core/catalog';
import { findBestRecipes } from '../../src/core/optimizer';
import { solve } from '../../src/core/solver';

const EVERY_ALTERNATE = Object.fromEntries(ALTERNATES.map((r) => [r.name, 1]));

describe('findBestRecipes', () => {
  test.each(['heavymodularframe', 'turbomotor', 'plastic', 'battery'])(
    'never does worse than standard for %s',
    (id) => {
      const goals = [{ id, rate: 10 }];
      const standard = solve(goals);
      for (const objective of ['machines', 'ore'] as const) {
        const best = solve(goals, findBestRecipes(goals, {}, EVERY_ALTERNATE, objective));
        expect(best[objective]).toBeLessThanOrEqual(standard[objective]);
      }
    },
  );

  test('never uses a recipe that is still locked', () => {
    const goals = [{ id: 'modularframe', rate: 10 }];
    const owned = { 'Adhered Iron Plate': 1 };
    const { nodes } = solve(goals, findBestRecipes(goals, {}, owned, 'ore'));
    const alternates = Object.values(nodes).flatMap((n) => (n.made?.recipe.alt ? n.made.recipe.name : []));
    expect(alternates.filter((name) => !(name in owned))).toEqual([]);
  });
});
