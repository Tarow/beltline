import { buildView } from '../../src/view';
import { describe, expect, test } from 'vitest';
import { ALTERNATES } from '../../src/core/catalog';
import type { Goal } from '../../src/plan/content';
import type { PlannerState } from '../../src/planner/state';
import {
  alertsOf,
  alertTexts,
  detailsOf,
  goal,
  listOf,
  newPlanner,
  nodeOf,
  plannerWith,
  takeNearest,
} from '../helpers';

const EVERY_ALTERNATE = Object.fromEntries(ALTERNATES.map((r) => [r.name, 1]));

/** Sets limits and has the planner make the most of them. */
const makeMost = (goals: Goal[], state: Partial<PlannerState>) => {
  const planner = plannerWith({ name: 'x', goals });
  planner.setState(state);
  buildView(planner).setup.most!.run!();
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

  test.each(['standard', 'machines'] as const)('goes on with what does not need what ran out: %s', (preset) => {
    const goals = [goal('ironplate', 5), goal('ironrod', 10), goal('wire', 100), goal('concrete', 7)];
    const planner = makeMost(goals, { preset, have: { ironore: 120, copperore: 120 } });
    expect(amounts(planner)).toEqual(['34.28', '68.57', '240', '7']);
    const { most } = buildView(planner).setup;
    expect(most).toMatchObject({ run: null, usedUp: 'Out of 2 items' });
    planner.setState({ dialog: 'limits' });
    expect(buildView(planner).limits!.text).toMatch(/Copper Ore runs out first, then Iron Ore\.$/);
    planner.setState({ have: { ironore: 120, copperore: 240 } });
    expect(buildView(planner).setup.most!.run, 'the wire can still grow').not.toBeNull();
  });

  test('leaves products alone that don’t need what is scarce', () => {
    const planner = makeMost([goal('ironrod', 100), goal('concrete', 10)], { have: { limestone: 1 } });
    expect(amounts(planner)).toEqual(['100', '0.33']);
  });

  test('keeps the proportions when it is done again with more', () => {
    const planner = makeMost([goal('heavymodularframe', 4), goal('motor', 10)], { have: { ironore: 5 } });
    planner.setState({ have: { ironore: 1275 } });
    buildView(planner).setup.most!.run!();
    expect(amounts(planner)).toEqual(['4', '10']);
  });

  test('stops at the largest amount there is', () => {
    expect(amounts(makeMost([goal('ironrod', 10)], { have: { ironore: 900000 } }))).toEqual(['100000']);
  });

  test('counts what is only imported like raw materials, and says what its supplier has', () => {
    const planner = plannerWith(
      { id: 'fuel', name: 'Fuel', goals: [goal('turbofuel', 100)], bring: { crudeoil: [{ from: 'oil' }] } },
      { id: 'oil', name: 'Oil', goals: [goal('crudeoil', 500)], site: { x: 0, y: 0 } },
    );
    planner.setState({ dialog: 'limits', have: { crudeoil: 400 } });
    const limits = () => buildView(planner).limits!;
    expect(limits().rows.find((r) => r.name === 'Crude Oil')!.note).toBe('Needs 180. Oil has 500 free');
    expect(limits().text).toBe('Enough for 222.22 Turbofuel /min. Crude Oil runs out first.');
    limits().done();
    expect(amounts(planner), 'a limit alone changes no amount').toEqual(['100']);
    buildView(planner).setup.most!.run!();
    expect(amounts(planner)).toEqual(['222.22']);

    planner.change({ goals: [goal('turbofuel', 250)] });
    expect(alertTexts(planner)).toContain('Crude Oil: 50 short');
  });

  test.each([
    [{ ironingot: 90 }, 30, '80'],
    [{ ironingot: 30 }, 10, '26.66'],
    [{ ironingot: 60 }, 0, '40'],
    [{ ironore: 60 }, 30, '60'],
  ])('counts what comes in on top: %o and %d ore', (partly, ironore, most) => {
    const bring = Object.fromEntries(Object.keys(partly).map((id) => [id, []]));
    expect(amounts(makeMost([goal('ironplate', 100)], { bring, partly, have: { ironore } }))).toEqual([most]);
  });

  test.each([1, 10])('counts a by-product that only comes once a part is made here, from %d', (start) => {
    const planner = makeMost([goal('battery', start)], {
      bring: { aluminasolution: [] },
      partly: { aluminasolution: 17.5 },
      have: { rawquartz: 3 },
    });
    expect(amounts(planner)).toEqual(['2.66']);
  });

  test.each([
    ['battery', 6, 1, '1.6'],
    ['heatsink', 113, 25, '6.66'],
  ])('a limit for something that %s does not need changes nothing', (item, scrap, rawquartz, most) => {
    const planner = makeMost([goal(item, 5)], {
      bring: { aluminumscrap: [] },
      partly: { aluminumscrap: scrap },
      have: { rawquartz, limestone: 0 },
    });
    expect(amounts(planner)).toEqual([most]);
  });

  test('scales all products that share a part of which some comes in', () => {
    const planner = makeMost([goal('ironplate', 40), goal('ironrod', 60)], {
      bring: { ironingot: [] },
      partly: { ironingot: 100 },
      have: { ironore: 10 },
    });
    expect(amounts(planner)).toEqual(['36.66', '55']);
    expect(alertsOf(planner)).toEqual([]);
  });

  test('"Max output" stays below a limit that is lower than what the nodes give', () => {
    const site = { x: 0, y: 0 };
    const planner = plannerWith({ name: 'x', goals: [goal('ironingot', 5)], have: { ironore: 15 }, site });
    takeNearest(planner);
    buildView(planner).setup.most!.run!();
    expect(amounts(planner)).toEqual(['15']);
    expect(planner.state.have).toEqual({ ironore: 15 });
  });

  test('says so when nothing can be made', () => {
    const planner = plannerWith({ name: 'x', goals: [goal('steelbeam', 10)] });
    planner.setState({ dialog: 'limits', have: { coal: 0 } });
    expect(buildView(planner).limits!.text).toBe("There isn't enough Coal to make anything.");
  });
});

test('a recipe that is not unlocked is only marked in the details, where it can be unlocked', () => {
  const planner = plannerWith({ name: 'x', goals: [goal('polymerresin', 30)] });
  expect(alertTexts(planner)).toEqual([]);
  const used = () => detailsOf(planner, 'polymerresin').recipes.find((r) => r.isOn)!;
  expect(detailsOf(planner, 'polymerresin').recipeTitle).toBe('Recipes');
  expect(used().isLocked).toBe(true);
  used().unlock!();
  expect(used()).toMatchObject({ isLocked: false, unlock: null });
});

test('a recipe says when it leads to another one that is not unlocked', () => {
  const planner = newPlanner({ goals: [goal('computer', 5)] });
  const residual = () => detailsOf(planner, 'plastic').recipes.find((r) => r.name === 'Residual Plastic')!;
  expect(residual()).toMatchObject({ effect: 'Needs Polymer Resin', isBetter: false });
  planner.setState({ owned: { 'Polymer Resin': 1 } });
  expect(residual().effect).toMatch(/less raw$/);
});

test('ways to make it are only offered once they differ, and none twice', () => {
  const planner = newPlanner({ goals: [goal('ironplate', 60)] });
  const ways = () => buildView(planner).setup.ways.map((w) => w.name);
  const shown = () => buildView(planner).setup.ways.map((w) => w.ore);
  expect(ways()).toEqual([]);
  planner.setState({ owned: { 'Pure Iron Ingot': 1 } });
  expect(ways()).toEqual(['Standard', 'Least raw']);
  expect(new Set(shown()).size).toBe(2);
  detailsOf(planner, 'ironingot')
    .recipes.find((r) => r.name === 'Pure Iron Ingot')!
    .pick();
  expect(ways(), 'the same as the least raw').toEqual(['Standard', 'Least raw']);
});

test('going back to the usual recipe leaves no mix of your own behind', () => {
  const planner = newPlanner({ goals: [goal('modularframe', 2)] });
  const pick = (name: string) =>
    detailsOf(planner, 'reinforcedironplate')
      .recipes.find((r) => r.name === name)!
      .pick();
  const ways = () => buildView(planner).setup.ways.map((w) => w.name);
  pick('Adhered Iron Plate');
  expect(ways()).toContain('Custom');
  planner.change({ bring: { reinforcedironplate: [] } });
  expect(ways(), 'the part is not made here').toEqual([]);
  planner.change({ bring: {} });
  pick('Reinforced Iron Plate');
  expect(ways()).toEqual([]);
  expect(planner.state).toMatchObject({ preset: 'standard', rec: {} });
});

test('a number of machines only counts for the recipe it was set for', () => {
  const planner = newPlanner({ goals: [goal('reinforcedironplate', 5)] });
  const usual = buildView(planner).setup.machines;
  detailsOf(planner, 'screws')
    .recipes.find((r) => r.name === 'Cast Screws')!
    .pick();
  planner.change({ pace: { screws: 0.4 } });
  buildView(planner)
    .setup.ways.find((w) => w.name === 'Standard')!
    .pick();
  expect(buildView(planner).setup.machines).toBe(usual);
  expect(planner.state.pace).toEqual({});
});

test('the way with the least raw material shows how much that is', () => {
  const planner = newPlanner({ goals: [goal('modularframe', 2)], owned: EVERY_ALTERNATE });
  const least = buildView(planner).setup.ways.find((w) => w.name === 'Least raw')!;
  least.pick();
  expect(least.ore).toBe(buildView(planner).setup.ore);
});

test('unlocking a recipe that was picked by hand selects the way that now comes to the same', () => {
  const planner = newPlanner({ goals: [goal('reinforcedironplate', 5)] });
  detailsOf(planner, 'screws')
    .recipes.find((r) => r.name === 'Cast Screws')!
    .pick();
  expect(planner.state.preset).toBe('custom');
  detailsOf(planner, 'screws').recipes.find((r) => r.unlock)!.unlock!();
  expect(planner.state).toMatchObject({ preset: 'machines', rec: {} });
  expect(buildView(planner).setup.ways.map((w) => w.name)).toEqual(['Standard', 'Fewest machines']);
});

test('the way with the least raw material is the only one if nothing takes fewer machines', () => {
  const planner = newPlanner({ goals: [goal('motor', 10)], owned: { 'Pure Iron Ingot': 1 } });
  expect(buildView(planner).setup.ways.map((w) => [w.name, w.machines])).toEqual([
    ['Standard', '61'],
    ['Least raw', '57'],
  ]);
});

test('recipes picked by hand select the way that comes to the same, and only then', () => {
  const planner = newPlanner({
    goals: [goal('encasedindustrialbeam', 20)],
    owned: { 'Encased Industrial Pipe': 1 },
  });
  const pick = (id: string, name: string) =>
    detailsOf(planner, id)
      .recipes.find((r) => r.name === name)!
      .pick();
  const rows = () => buildView(planner).setup.ways.map((w) => [w.isOn, w.name, w.machines, w.ore]);
  const onLeast = [
    [false, 'Standard', '22', '840'],
    [true, 'Least raw', '22', '660'],
  ];

  buildView(planner)
    .setup.ways.find((w) => w.name === 'Least raw')!
    .pick();
  expect(rows()).toEqual(onLeast);
  pick('encasedindustrialbeam', 'Encased Industrial Beam');
  expect(planner.state.preset).toBe('standard');
  pick('encasedindustrialbeam', 'Encased Industrial Pipe');
  expect(rows()).toEqual(onLeast);

  pick('steelpipe', 'Iron Pipe');
  expect(rows()).toEqual([
    [false, 'Standard', '22', '840'],
    [false, 'Least raw', '22', '660'],
    [true, 'Custom', '33', '780'],
  ]);
  planner.setAmount(0, 40);
  expect(planner.state.preset).toBe('custom');
  planner.setAmount(0, 20);

  pick('steelpipe', 'Steel Pipe');
  expect(rows()).toEqual(onLeast);
  planner.setAmount(0, 40);
  expect(planner.state.preset).toBe('ore');
});

test('the build list says where a part comes from', () => {
  const planner = plannerWith(
    {
      id: 'x',
      name: 'Frames',
      goals: [goal('reinforcedironplate', 5)],
      bring: { ironplate: [{ from: 'y' }], screws: [] },
    },
    { id: 'y', name: 'Plates', goals: [goal('ironplate', 60)] },
  );
  const source = (name: string) => listOf(planner).sources.find((s) => s.name === name)!.what;
  expect([source('Iron Plate'), source('Screws')]).toEqual(['From Plates', 'Not decided']);
});

test('a plan that is only called after the part is another plan', () => {
  const planner = plannerWith(
    { id: 'x', name: '', goals: [goal('modularframe', 2)], bring: { reinforcedironplate: [{ from: 'y' }] } },
    { id: 'y', name: '', goals: [goal('reinforcedironplate', 5)] },
  );
  expect(detailsOf(planner, 'reinforcedironplate').source).toBe(' from another plan');
  planner.write({
    ...planner.store.load(),
    plans: planner.state.plans.map((p, i) => (i ? { ...p, name: 'Plates' } : p)),
  });
  expect(detailsOf(planner, 'reinforcedironplate').source).toBe(' from Plates');
});

test('an amount typed with the product counts, and a product that is there already is not missing', () => {
  const planner = newPlanner({ goals: [goal('cable', 30)] });
  const search = (picking: number | 'new', query: string) => {
    planner.openDialog('picker');
    planner.setState({ picking, query });
    return buildView(planner).picker!;
  };
  expect(search(1, 'cables').emptyText).toBe('Cable is already in this plan.');
  search(1, '12 motors').pickFirst();
  expect(planner.state.goals).toEqual([goal('cable', 30), goal('motor', 12)]);
  search('new', '10 motors').pickFirst();
  expect(planner.state.goals).toEqual([goal('motor', 10)]);
  search('new', '1,200 wire').pickFirst();
  expect(planner.state.goals).toEqual([goal('wire', 1200)]);
  search('new', '37.5 plastic').pickFirst();
  expect(planner.state.goals).toEqual([goal('plastic', 37.5)]);
});

test('the build list says that a limit was set by hand', () => {
  const planner = newPlanner({ goals: [goal('ironplate', 100)], have: { ironore: 10 } });
  expect(listOf(planner).sources[0].shortage).toBe('140 short');
});

test('a shortage is part of what a card is called', () => {
  const planner = newPlanner({ goals: [goal('ironplate', 100)], have: { ironore: 10 } });
  const card = buildView(planner).chart!.cards.find((c) => c.id === 'ironore')!;
  expect(card).toMatchObject({ note: '140 short', label: 'Iron Ore, 150 a minute, 140 short' });
});

test('what is left over or built is part of what a card is called', () => {
  const planner = newPlanner({ goals: [goal('plastic', 20)] });
  const card = (id: string) => buildView(planner).chart!.cards.find((c) => c.id === id)!;
  expect(card('heavyoilresidue').label).toBe('Heavy Oil Residue, 10 a minute, left over');
  planner.change({
    built: { plastic: { recipe: 'Plastic', machines: [{ machine: 'Refinery', count: 1, shards: 0 }] } },
  });
  expect(card('plastic').isBuilt).toBe(true);
  expect(card('plastic').label).toBe('Plastic, 20 a minute, 1 Refinery, built');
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

test('where a product goes adds up to all there is', () => {
  const planner = newPlanner({ goals: [goal('cable', 10), goal('wire', 30)] });
  expect(detailsOf(planner, 'wire').uses.rows.map((r) => [r.name, r.amount])).toEqual([
    ['Cable', '20'],
    ['Product of this plan', '30'],
  ]);
  expect(detailsOf(planner, 'cable').uses.rows).toEqual([]);
});

test('speeds are only offered once they make a difference', () => {
  const speeds = (amount: number, speed = 1) => {
    const planner = newPlanner({ goals: [goal('fuel', amount)], speed });
    planner.openDialog('power');
    return buildView(planner).power!.speeds.length;
  };
  expect(speeds(40)).toBe(0);
  expect(speeds(400)).toBe(4);
  expect(speeds(40, 2.5), 'to get back to 100%').toBe(2);
  expect(speeds(60), 'faster than 150% changes nothing').toBe(2);
});

test('a plan says by how much it goes over what there is', () => {
  const planner = plannerWith({ name: 'x', goals: [goal('ironingot', 111)], have: { ironore: 100 } });
  expect(alertsOf(planner)).toMatchObject([{ text: 'Iron Ore: 11 short', note: 'limited to 100/min' }]);
});
