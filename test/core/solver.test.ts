import { describe, expect, test } from 'vitest';
import { DEFAULT_RECIPE, RECIPE_BY_NAME } from '../../src/core/catalog';
import { solve } from '../../src/core/solver';
import type { Rates } from '../../src/types';

const MAKEABLE = Object.keys(DEFAULT_RECIPE);

describe('solve', () => {
  test.each(MAKEABLE)('makes exactly as much %s as is used', (id) => {
    const { nodes, loops } = solve([{ id, rate: 10 }]);
    expect(loops).toBe(false);
    const net: Rates = {};
    const add = (item: string, amount: number) => (net[item] = (net[item] ?? 0) + amount);
    Object.values(nodes).forEach((n) => {
      add(n.id, n.rate);
      Object.entries(n.ins).forEach(([item, amount]) => add(item, -amount));
      Object.entries(n.by).forEach(([item, amount]) => add(item, amount));
    });
    Object.values(nodes).forEach((n) => {
      const expected = (n.id === id ? 10 : 0) + n.spare;
      expect(Math.abs(net[n.id] - expected), n.id).toBeLessThan(1e-4 * Math.max(1, expected));
    });
  });

  test('two products share the parts they have in common', () => {
    const rod = solve([{ id: 'ironrod', rate: 30 }]);
    const both = solve([
      { id: 'ironrod', rate: 30 },
      { id: 'screws', rate: 40 },
    ]);
    // 40 screws take 10 more rods.
    expect(rod.nodes.ironrod.rate).toBe(30);
    expect(both.nodes.ironrod.rate).toBe(40);
  });

  test('a part that is brought in needs nothing here', () => {
    const { nodes } = solve([{ id: 'screws', rate: 40 }], {}, { ironrod: true });
    expect(nodes.ironrod.made).toBeNull();
    expect(nodes.ironore).toBeUndefined();
  });

  test('overclocking takes fewer machines, more power and the right number of shards', () => {
    const goals = [{ id: 'ironrod', rate: 60 }];
    const normal = solve(goals);
    const fast = solve(goals, {}, {}, {}, 2.5);
    expect(normal.nodes.ironrod.made).toMatchObject({ count: 4, shards: 0 });
    expect(fast.nodes.ironrod.made).toMatchObject({ count: 2, clock: 2, shards: 2 });
    expect(fast.power).toBeGreaterThan(normal.power);
    expect(fast.ore).toBe(normal.ore);
  });

  test('machines with a fixed power draw keep it', () => {
    expect(
      ['Ballistic Warp Drive', 'Biochemical Sculptor', 'Nuclear Pasta'].map((n) => RECIPE_BY_NAME[n].power),
    ).toEqual([55, 75, 1000]);
  });
});
