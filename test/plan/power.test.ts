import { describe, expect, test } from 'vitest';
import { POWER, RECIPES_BY_ITEM } from '../../src/core/catalog';
import { findBestRecipes } from '../../src/core/optimizer';
import { solve } from '../../src/core/solver';
import { buildView } from '../../src/view';
import { detailsOf, goal, listOf, mapOf, newPlanner, plannerWith } from '../helpers';

const site = { x: 0, y: 0 };
const fuelNamed = (name: string) => RECIPES_BY_ITEM[POWER].find((r) => r.name === `Power (${name})`)!;

describe('generators', () => {
  test.each([
    ['Coal', 'Coal-Powered Generator', 1500, 20, { coal: 300, water: 900 }, {}],
    ['Compacted Coal', 'Coal-Powered Generator', 1500, 20, { compactedcoal: 142.857, water: 900 }, {}],
    ['Fuel', 'Fuel-Powered Generator', 1500, 6, { fuel: 120 }, {}],
    ['Rocket Fuel', 'Fuel-Powered Generator', 1500, 6, { rocketfuel: 25 }, {}],
    ['Solid Biofuel', 'Biomass Burner', 1500, 50, { solidbiofuel: 200 }, {}],
    ['Uranium Fuel Rod', 'Nuclear Power Plant', 5000, 2, { uraniumfuelrod: 0.4, water: 480 }, { uraniumwaste: 20 }],
    [
      'Plutonium Fuel Rod',
      'Nuclear Power Plant',
      5000,
      2,
      { plutoniumfuelrod: 0.2, water: 480 },
      { plutoniumwaste: 2 },
    ],
    ['Ficsonium Fuel Rod', 'Nuclear Power Plant', 5000, 2, { ficsoniumfuelrod: 2, water: 480 }, {}],
  ])('take the right amounts of %s', (fuel, machine, rate, count, ins, by) => {
    const recipe = fuelNamed(fuel);
    const { made, ins: taken, by: left } = solve([{ id: POWER, rate }], { [POWER]: recipe }).nodes[POWER];
    expect(made).toMatchObject({ count, power: 0, recipe: { machine } });
    const rounded = (rates: Record<string, number>) =>
      Object.fromEntries(Object.entries(rates).map(([id, q]) => [id, Math.round(q * 1000) / 1000]));
    expect(rounded(taken)).toEqual(ins);
    expect(rounded(left)).toEqual(by);
  });

  test.each(['machines', 'ore'] as const)('keep their fuel with the best recipes for %s', (objective) => {
    const goals = [{ id: POWER, rate: 5000 }];
    expect(findBestRecipes(goals, {}, {}, objective)[POWER]).toBeUndefined();
    const fuel = { [POWER]: fuelNamed('Fuel') };
    expect(findBestRecipes(goals, {}, {}, objective, 1, fuel)[POWER]).toBe(fuel[POWER]);
  });
});

describe('a plan that makes power', () => {
  const plant = (rate = 1500) => newPlanner({ goals: [goal(POWER, rate)] });
  const pickFuel = (planner: ReturnType<typeof newPlanner>, name: string) =>
    detailsOf(planner, POWER)
      .recipes.find((r) => r.name === `Power (${name})`)!
      .pick();
  const fuelIn = (planner: ReturnType<typeof newPlanner>) => planner.derive().solution.nodes[POWER].made!.recipe.name;

  test('keeps its fuel whichever way the rest is made', () => {
    const planner = plant();
    expect(fuelIn(planner)).toBe('Power (Coal)');
    pickFuel(planner, 'Turbofuel');
    expect(planner.state.preset, 'a fuel is no mix of recipes').toBe('standard');
    for (const preset of ['standard', 'machines', 'ore', 'custom'] as const) {
      planner.setState({ preset });
      expect(fuelIn(planner), preset).toBe('Power (Turbofuel)');
    }
    planner.setState({ preset: 'standard' });
    pickFuel(planner, 'Coal');
    expect(planner.state.rec).toEqual({});
  });

  test('takes its fuel along in a link', () => {
    const planner = plant();
    pickFuel(planner, 'Fuel');
    expect(planner.library.portable()).toMatchObject({ preset: 'standard', rec: { power: 'Power (Fuel)' } });
  });

  test('says MW and not a minute', () => {
    const planner = plant();
    const view = buildView(planner);
    expect(view.setup.goals[0]).toMatchObject({ unit: 'MW', amountLabel: 'Power in MW' });
    expect(view.setup.summary.text).toBe('1,500 MW');
    expect(view.chart!.cards.find((c) => c.id === POWER)).toMatchObject({ rate: '1,500', unit: 'MW' });
    expect(detailsOf(planner, POWER)).toMatchObject({ unit: ' MW', source: '', recipeTitle: 'Fuel', supplier: null });
    expect(listOf(planner).steps.at(-1)!.rate).toBe('1,500 MW');
  });
});

test('the map says what all factories make and use, without quick plans', () => {
  const planner = plannerWith(
    { id: 'a', name: 'Plant', goals: [goal(POWER, 1500)], site },
    { id: 'b', name: 'Plates', goals: [goal('ironplate', 200)], site: { x: 900, y: 0 } },
    { id: 'c', name: 'Idea', goals: [goal(POWER, 9000)] },
  );
  const overview = () => {
    planner.openPage('map');
    return buildView(planner).map!.panel.overview!.power;
  };
  const { used } = planner.network.power();
  expect(used).toBeGreaterThan(40);
  expect(overview()).toBe(`Makes 1,500 MW, uses ${Math.round(used)} MW`);
  planner.library.takeOffMap(planner.state.plans[0].id, 'Plant');
  expect(planner.network.power().made).toBe(0);
});

test('power is not listed as something to export', () => {
  const planner = plannerWith({ name: 'Plant', goals: [goal(POWER, 1500), goal('ironplate', 20)], site });
  expect(mapOf(planner).panel.factory!.exports.map((e) => e.name)).toEqual(['Iron Plate']);
  expect(mapOf(planner).panel.factory!.makes).toBe('1,500 MW, 20 Iron Plate');
});
