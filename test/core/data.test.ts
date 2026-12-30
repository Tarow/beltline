import { expect, test } from 'vitest';
import { ALL_RECIPES } from '../../src/core/catalog';
import { BUILD_COSTS, MINING_POWER, STACK_SIZES } from '../../src/data/buildCosts';
import { ITEMS, MACHINES } from '../../src/data/recipes';
import { NODES } from '../../src/data/world';

test('recipes only name items and machines that exist', () => {
  for (const r of ALL_RECIPES) {
    const items = [r.item, ...Object.keys(r.ins), ...Object.keys(r.by)];
    expect(
      items.filter((id) => !(id in ITEMS)),
      r.name,
    ).toEqual([]);
    expect(r.machine in MACHINES, r.name).toBe(true);
    expect(r.out, r.name).toBeGreaterThan(0);
  }
});

test('every machine has a build cost, in items that have a stack size', () => {
  for (const machine of new Set([...ALL_RECIPES.map((r) => r.machine), ...Object.keys(MINING_POWER)])) {
    const cost = Object.keys(BUILD_COSTS[machine] ?? {});
    expect(cost.length, machine).toBeGreaterThan(0);
    expect(
      cost.filter((id) => !STACK_SIZES[id]),
      machine,
    ).toEqual([]);
  }
});

test('nodes know their own place in the list, which saved plans refer to', () => {
  expect(NODES.every((n, i) => n.index === i && n.item in ITEMS)).toBe(true);
});
