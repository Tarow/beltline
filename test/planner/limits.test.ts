import { buildView } from '../../src/view';
import { describe, expect, test } from 'vitest';
import { ALTERNATES } from '../../src/core/catalog';
import type { Goal } from '../../src/plan/content';
import type { PlannerState } from '../../src/planner/state';
import { alertsOf, goal, nodeOf, plannerWith } from '../helpers';

const EVERY_ALTERNATE = Object.fromEntries(ALTERNATES.map((r) => [r.name, 1]));

/** Sets what there is and has the planner make the most of it. */
const makeMost = (goals: Goal[], state: Partial<PlannerState>) => {
  const planner = plannerWith({ name: 'x', goals });
  planner.setState({ ...state, dialog: 'limits' });
  buildView(planner).limits!.apply();
  return planner;
};
const amounts = (planner: ReturnType<typeof plannerWith>) => planner.state.goals.map((g) => g.text);

describe('making the most of what there is', () => {
  test.each(['standard', 'machines', 'ore'] as const)('uses it up and never needs more: %s', (preset) => {
    const planner = makeMost([goal('heavymodularframe', 4), goal('motor', 10)], {
      preset,
      have: { ironore: 700, limestone: 200 },
      owned: { 'Pure Iron Ingot': 1, 'Wet Concrete': 1, 'Cast Screws': 1 },
    });
    const [iron, limestone] = [nodeOf(planner, 'ironore').rate, nodeOf(planner, 'limestone').rate];
    expect(iron).toBeLessThanOrEqual(700.01);
    expect(limestone).toBeLessThanOrEqual(200.01);
    expect(iron > 690 || limestone > 197).toBe(true);
    expect(alertsOf(planner)).toEqual([]);
  });

  test.each([
    { item: 'motor', from: 5, owned: ['Copper Alloy Ingot', 'Bolted Frame'], ore: 'ironore', has: 120, atLeast: 0 },
    {
      item: 'stator',
      from: 10,
      owned: ['Iron Alloy Ingot', 'Pure Copper Ingot'],
      ore: 'copperore',
      has: 120,
      atLeast: 74,
    },
    {
      item: 'modularframe',
      from: 1,
      owned: ['Wet Concrete', 'Pure Iron Ingot'],
      ore: 'ironore',
      has: 30,
      atLeast: 1.8,
    },
  ])('works when the best recipes change with the amount: $item', ({ item, from, owned, ore, has, atLeast }) => {
    const planner = makeMost([goal(item, from)], {
      owned: Object.fromEntries(owned.map((name) => [name, 1])),
      preset: 'machines',
      have: { [ore]: has },
    });
    expect(nodeOf(planner, ore).rate).toBeLessThanOrEqual(has + 0.01);
    expect(Number(amounts(planner)[0])).toBeGreaterThanOrEqual(atLeast);
  });

  test.each<[string, number, Record<string, number>, (text: string) => boolean]>([
    [
      'plutoniumfuelrod',
      5,
      { uranium: 84.38, water: 252.96, ironore: 35.44, sulfur: 1617.86, bauxite: 216 },
      () => true,
    ],
    ['versatileframework', 10, { ironore: 240, coal: 120 }, (text) => Number(text) > 50],
    [
      'turbomotor',
      30,
      { copperore: 60, ironore: 240, cateriumore: 780, coal: 600, bauxite: 60 },
      (text) => text !== '30',
    ],
  ])('fits where recipes switch a lot: %s', (item, from, have, isGood) => {
    const planner = makeMost([goal(item, from)], { have, owned: EVERY_ALTERNATE, preset: 'machines' });
    expect(alertsOf(planner)).toEqual([]);
    expect(isGood(amounts(planner)[0])).toBe(true);
  });

  test('leaves products alone that don’t need what is scarce', () => {
    const planner = makeMost([goal('ironrod', 100), goal('concrete', 10)], { have: { limestone: 1 } });
    expect(amounts(planner)).toEqual(['100', '0.33']);
  });

  test('keeps the proportions when it is done again with more', () => {
    const planner = makeMost([goal('heavymodularframe', 4), goal('motor', 10)], { have: { ironore: 5 } });
    planner.setState({ dialog: 'limits', have: { ironore: 1275 } });
    buildView(planner).limits!.apply();
    expect(amounts(planner)).toEqual(['4', '10']);
  });

  test('stops at the largest amount there is', () => {
    expect(amounts(makeMost([goal('ironrod', 10)], { have: { ironore: 900000 } }))).toEqual(['100000']);
  });

  test('says so when nothing can be made', () => {
    const planner = plannerWith({ name: 'x', goals: [goal('steelbeam', 10)] });
    planner.setState({ dialog: 'limits', have: { coal: 0 } });
    expect(buildView(planner).limits).toMatchObject({
      text: "There isn't enough Coal to make anything.",
      canApply: false,
    });
  });
});

test('typing an amount is one step to undo and accepts small decimals', () => {
  const planner = plannerWith({ name: 'x', goals: [goal('ironrod', 10)] });
  planner.setState({ dialog: 'limits' });
  const steps = planner.state.past.length;
  const row = () => buildView(planner).limits!.rows[0];
  ['0', '0.', '0.0', '0.05'].forEach((text) => row().type(text));
  expect(row().text).toBe('0.05');
  row().commit();
  expect(planner.state.have).toEqual({ ironore: 0.05 });
  expect(planner.state.past).toHaveLength(steps + 1);
});
