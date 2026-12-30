import { expect, test } from 'vitest';
import { CARD_HEIGHT, layoutChart, routeBelts } from '../../src/chart/layout';
import { DEFAULT_RECIPE } from '../../src/core/catalog';
import { solve } from '../../src/core/solver';

test.each(Object.keys(DEFAULT_RECIPE))('cards never overlap in the chart for %s', (id) => {
  const { order, nodes } = solve([{ id, rate: 10 }]);
  const { slots } = layoutChart(order, nodes);
  const cards = order.map((k) => slots[k]);
  const overlapping = cards.filter((a, i) =>
    cards.slice(i + 1).some((b) => a.x === b.x && Math.abs(a.y - b.y) < CARD_HEIGHT),
  );
  expect(overlapping).toEqual([]);
});

test('every part gets a belt to each step that uses it', () => {
  const { order, nodes } = solve([{ id: 'heavymodularframe', rate: 10 }]);
  const { belts, slots } = layoutChart(order, nodes);
  const routed = routeBelts(
    belts,
    (id) => slots[id],
    () => false,
  );
  for (const id of order)
    for (const used of Object.keys(nodes[id].ins))
      expect(routed.some((b) => b.from === used && b.to === id && b.path.startsWith('M'))).toBe(true);
});
