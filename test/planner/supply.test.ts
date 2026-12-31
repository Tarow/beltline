import { buildView } from '../../src/view';
import { describe, expect, test } from 'vitest';
import { RECIPE_BY_NAME } from '../../src/core/catalog';
import { findBestRecipes } from '../../src/core/optimizer';
import { solve } from '../../src/core/solver';
import type { Planner } from '../../src/planner/Planner';
import {
  alertsOf,
  alertTexts,
  deletePlan,
  detailsOf,
  editPlan,
  goal,
  listOf,
  newPlanner,
  nodeOf,
  plannerWith,
} from '../helpers';

const FRAMES = {
  id: 'x',
  name: 'Frames',
  goals: [goal('reinforcedironplate', 10)],
  bring: { ironplate: [{ from: 'y' }] },
};
const PLATES = { id: 'y', name: 'Plates', goals: [goal('ironplate', 50)] };
const PLACED = { site: { x: 0, y: 0 } };

describe('parts from another plan', () => {
  test('are missing in the list of plans on both sides, also once the supplier is gone', () => {
    const planner = plannerWith({ ...FRAMES, ...PLACED }, { ...PLATES, ...PLACED });
    const warnings = () => {
      planner.openPage('plans');
      return buildView(planner).plans!.factories.map((r) => r.status);
    };
    expect(warnings()).toEqual(['Iron Plate: 10 short', 'Iron Plate: 10 short for others']);
    deletePlan(planner, planner.state.plans[1].id);
    expect(warnings()).toEqual(['Iron Plate: 60 short']);
  });

  test('are counted there, and shortages are named on both sides', () => {
    const planner = plannerWith({ ...FRAMES, ...PLACED }, PLATES);
    const [frames, plates] = planner.state.plans;
    expect(planner.state.bring.ironplate, 'links follow the new ids').toEqual([{ from: plates.id }]);
    expect(nodeOf(planner, 'ironplate').rate).toBe(60);
    expect(alertTexts(planner)).toEqual(['Iron Plate: 10 short']);

    planner.openPlan(plates.id);
    expect(alertTexts(planner)).toEqual(['Iron Plate: 10 short for others']);
    const { customers } = detailsOf(planner, 'ironplate');
    expect(customers!.rows).toMatchObject([{ name: 'Frames', amount: '60' }]);
    expect(customers!.note).toBe('10 short');
    planner.setAmount(0, 60);
    expect(alertsOf(planner)).toEqual([]);
    expect(detailsOf(planner, 'ironplate').customers!.note).toBe('All used');

    planner.openPlan(frames.id);
    expect(alertsOf(planner)).toEqual([]);
  });

  test('come from the plan with the most to spare, or from a new one', () => {
    const planner = plannerWith(
      { name: 'Frames', goals: [goal('reinforcedironplate', 10)] },
      { name: 'Small', goals: [goal('ironplate', 5)] },
      { name: 'Big', goals: [goal('ironplate', 90)] },
    );
    detailsOf(planner, 'ironplate').supplier!.toggle();
    expect(planner.state.bring.ironplate).toEqual([{ from: planner.state.plans[2].id }]);

    detailsOf(planner, 'screws').supplier!.toggle();
    expect(planner.state.bring.screws, 'no plan makes screws yet').toEqual([]);
    detailsOf(planner, 'screws').suppliers!.start!.run();
    const started = planner.state.plans[3];
    expect(started.goals).toEqual([goal('screws', 120)]);
    expect(planner.state.bring.screws).toEqual([{ from: started.id }]);
    expect(alertsOf(planner)).toEqual([]);
  });

  test('are never spread over several plans without being asked for', () => {
    const planner = plannerWith(
      { name: 'Frames', goals: [goal('reinforcedironplate', 10)] },
      { ...PLATES, id: 'a' },
      { ...PLATES, id: 'b' },
    );
    detailsOf(planner, 'ironplate').supplier!.toggle();
    expect(planner.state.bring.ironplate).toEqual([]);
    expect(alertsOf(planner), 'not decided is no warning').toEqual([]);
  });

  test('come from the nearest factory that has enough, and only then from a quick plan', () => {
    const plates = (name: string, rate: number, x?: number) => ({
      name,
      goals: [goal('ironplate', rate)],
      ...(x === undefined ? {} : { site: { x, y: 0 } }),
    });
    const planner = plannerWith(
      { name: 'Frames', goals: [goal('reinforcedironplate', 10)], ...PLACED },
      plates('Idea', 500),
      plates('Far', 200, 2000),
      plates('Near', 100, 500),
      plates('Small', 40, 100),
    );
    detailsOf(planner, 'ironplate').supplier!.toggle();
    const options = () => detailsOf(planner, 'ironplate').suppliers!.options;
    expect(options().map((o) => [o.name, o.isOn])).toEqual([
      ['Far', false],
      ['Near', true],
      ['Small', false],
      ['Idea', false],
    ]);
    expect(options()[3].about).toContain('Quick plan');
    options()[1].pick();
    expect(planner.state.bring.ironplate).toEqual([]);
    expect(options().filter((o) => o.isOn)).toEqual([]);
  });

  test('are reserved by factories and not by quick plans, which still see what they lack', () => {
    const planner = plannerWith(FRAMES, PLATES);
    const [frames, plates] = planner.state.plans.map((p) => p.id);
    const flows = () => planner.network.flows();
    expect(flows().free(plates, 'ironplate')).toBe(50);
    expect(flows().shortage(plates, 'ironplate')).toBe(-50);
    expect(alertTexts(planner)).toEqual(['Iron Plate: 10 short']);
    planner.change({ site: { x: 0, y: 0 } });
    expect(flows().free(plates, 'ironplate')).toBe(0);
    planner.openPlan(plates);
    expect(alertTexts(planner)).toEqual(['Iron Plate: 10 short for others']);
    planner.library.remove(frames, 'Frames');
    expect(flows().free(plates, 'ironplate'), 'free again').toBe(50);
  });

  test('a source that was deleted stays until another one is picked, and undo brings it back', () => {
    const planner = plannerWith({ ...FRAMES, ...PLACED }, PLATES);
    const plates = planner.state.plans[1].id;
    planner.library.remove(plates, 'Plates');
    const { options } = detailsOf(planner, 'ironplate').suppliers!;
    expect(options.map((o) => [o.name, o.note])).toEqual([['Deleted plan', '60 short']]);
    planner.library.restore();
    expect(alertTexts(planner)).toEqual(['Iron Plate: 10 short']);
  });

  test('plans that feed each other do no harm, and a deleted supplier is named', () => {
    const planner = plannerWith(FRAMES, { ...PLATES, bring: { ironingot: [{ from: 'x' }] } });
    buildView(planner);
    deletePlan(planner, planner.state.plans[1].id);
    expect(alertsOf(planner).map((a) => a.note)).toEqual(['from a deleted plan']);
  });

  test('are made here once they become a product, until that is undone', () => {
    const planner = plannerWith(FRAMES, { ...PLATES, goals: [goal('ironplate', 60)] });
    planner.change({ goals: [...planner.state.goals, goal('ironplate', 20)] });
    expect(planner.state.bring).toEqual({});
    expect(alertsOf(planner)).toEqual([]);
    planner.undo();
    expect(planner.state.bring.ironplate).toEqual([{ from: planner.state.plans[1].id }]);
  });
});

describe('parts from several plans', () => {
  test('that are no longer made lead to who takes them, and nothing is changed', () => {
    const planner = plannerWith(
      { ...FRAMES, ...PLACED, id: 'a', name: 'A', goals: [goal('reinforcedironplate', 5)] },
      { ...FRAMES, ...PLACED, id: 'b', name: 'B', goals: [goal('reinforcedironplate', 5)] },
      { id: 'y', name: 'Plates', goals: [goal('ironrod', 10)] },
    );
    const supplier = planner.state.plans[2].id;
    expect(alertTexts(planner), 'only what this plan misses').toEqual(['Iron Plate: 30 short']);
    planner.openPlan(supplier);
    expect(alertsOf(planner)).toMatchObject([{ text: 'Iron Plate: 60 short for others', note: 'to A and 1 more' }]);
    const { goals, plans } = planner.state;
    alertsOf(planner)[0].go();
    expect(planner.state).toMatchObject({ planId: plans[0].id, open: 'ironplate' });
    planner.openPlan(supplier);
    expect(planner.state.goals).toEqual(goals);
  });

  test('are only split up by amount once there are several sources', () => {
    const planner = plannerWith(FRAMES, PLATES, { ...PLATES, id: 'z', name: 'More plates' });
    const options = () => detailsOf(planner, 'ironplate').suppliers!.options;
    const amounts = () => options().flatMap((o) => (o.take ? [o.take.text] : []));
    expect(amounts()).toEqual([]);
    options()
      .find((o) => o.name === 'More plates')!
      .pick();
    expect(amounts()).toEqual(['50', '10']);
  });

  test('are missed by all factories that take them, for as much as is missing at the supplier', () => {
    const taker = (id: string, rate: number) => ({
      ...FRAMES,
      ...PLACED,
      id,
      name: id,
      goals: [goal('reinforcedironplate', rate)],
    });
    const planner = plannerWith(taker('A', 10), taker('B', 20), {
      ...PLATES,
      ...PLACED,
      goals: [goal('ironplate', 60)],
    });
    const [a, b, plates] = planner.state.plans.map((p) => p.id);
    const shortAt = (id: string) => planner.network.supply('ironplate', id)!.short;
    expect(planner.network.flows().shortage(plates, 'ironplate')).toBe(120);
    expect([shortAt(a), shortAt(b)]).toEqual([40, 80]);
    detailsOf(planner, 'ironplate').suppliers!.start!.run();
    expect(alertsOf(planner), 'the new plan covers all of it').toEqual([]);
  });

  test('can be asked for in any amount, and no factory is dropped for it', () => {
    const planner = plannerWith(FRAMES, PLATES, { ...PLATES, id: 'z', name: 'More plates' });
    const option = (name: string) => detailsOf(planner, 'ironplate').suppliers!.options.find((o) => o.name === name)!;
    option('More plates').pick();
    const { take } = option('Plates');
    if (!take) throw new Error('No amount to set');
    take.type('500');
    take.commit();
    expect([option('Plates'), option('More plates')]).toMatchObject([
      { isOn: true, take: { text: '60' }, note: '10 short' },
      { isOn: true, take: { text: '0' }, note: '50 left' },
    ]);
  });

  test('can be asked for where nothing is free, also when the others cover it', () => {
    const planner = plannerWith(
      { ...FRAMES, ...PLACED, goals: [goal('reinforcedironplate', 5)] },
      PLATES,
      { id: 'z', name: 'Busy', goals: [goal('ironplate', 30)] },
      { ...FRAMES, ...PLACED, id: 'w', goals: [goal('reinforcedironplate', 5)], bring: { ironplate: [{ from: 'z' }] } },
    );
    const busy = () => detailsOf(planner, 'ironplate').suppliers!.options.find((o) => o.name === 'Busy')!;
    expect(busy()).toMatchObject({ isOn: false, note: '0 free' });
    busy().pick();
    expect(busy()).toMatchObject({ isOn: true, take: { text: '0' } });
    expect(planner.state.toast).toBeNull();
    expect(alertsOf(planner)).toEqual([]);
  });

  test('a raw material can come from two mines, half from each', () => {
    const mine = (id: string, x: number) => ({ id, name: id, goals: [goal('sulfur', 250)], site: { x, y: 0 } });
    const user = { id: 'user', name: 'User', goals: [goal('blackpowder', 1000)], site: { x: 0, y: 0 } };
    const planner = plannerWith(user, mine('North', 500), mine('South', 900));
    const need = nodeOf(planner, 'sulfur').rate;
    expect(need).toBe(500);
    const suppliers = () => detailsOf(planner, 'sulfur').suppliers!;
    planner.supply.toggle('sulfur', need);
    expect(suppliers().total).toBeNull();
    const pick = (name: string) =>
      suppliers()
        .options.find((o) => o.name === name)!
        .pick();
    pick('North');
    pick('South');
    expect(suppliers().total!.text).toBe('500 of 500 covered');
    expect(planner.network.supply('sulfur')!.suppliers.map((s) => [s.name, s.rate])).toEqual([
      ['North', 250],
      ['South', 250],
    ]);
  });

  test('covers what is short, also of a part that comes out as a by-product', () => {
    const plastic = { id: 'x', name: 'Plastic', goals: [goal('plastic', 20)] };
    const coke = {
      id: 'y',
      name: 'Coke',
      goals: [goal('petroleumcoke', 60)],
      bring: { heavyoilresidue: [{ from: 'x' }] },
      ...PLACED,
    };
    const maker = plannerWith(plastic, coke);
    const customers = () => detailsOf(maker, 'heavyoilresidue').customers!;
    expect(customers().note).toBe('10 short');
    const taker = plannerWith(coke, plastic);
    const suppliers = () => detailsOf(taker, 'heavyoilresidue').suppliers!;
    expect(suppliers().total!.text).toBe('10 of 20 covered');
  });
});

describe('undo after starting a plan for a part', () => {
  const start = (item = 'screws', goals = [goal('reinforcedironplate', 5)]) => {
    const planner = plannerWith({ name: 'A', goals });
    detailsOf(planner, item).supplier!.toggle();
    detailsOf(planner, item).suppliers!.start!.run();
    return { planner, startedId: planner.state.plans[1].id };
  };

  test('removes that plan, and redo brings it back', () => {
    const { planner } = start();
    expect(planner.state.plans).toHaveLength(2);
    planner.undo();
    expect(planner.state.plans).toHaveLength(1);
    planner.redo();
    expect(planner.state.plans).toHaveLength(2);
    expect(alertsOf(planner)).toEqual([]);
  });

  test('makes it the same way as before, with the recipes that matter there', () => {
    const planner = plannerWith({ name: 'A', goals: [goal('modularframe', 10)], speed: 2 });
    const rec = { screws: RECIPE_BY_NAME['Cast Screws'], ironplate: RECIPE_BY_NAME['Coated Iron Plate'] };
    planner.change({ rec, preset: 'custom' });
    detailsOf(planner, 'screws').supplier!.toggle();
    detailsOf(planner, 'screws').suppliers!.start!.run();
    expect(planner.state.plans[1]).toMatchObject({ speed: 2, preset: 'custom', rec: { screws: 'Cast Screws' } });
    expect(planner.state.plans[1].rec).not.toHaveProperty('ironplate');
  });

  test('keeps it when someone worked on it', () => {
    const { planner, startedId } = start('ironrod', [goal('modularframe', 10)]);
    editPlan(planner, startedId, (p) => ({ ...p, goals: [...p.goals, goal('cable', 9)] }));
    planner.undo();
    expect(planner.state.plans).toHaveLength(2);
  });

  test('keeps it when another plan already takes from it', () => {
    const { planner } = start();
    planner.save();
    const data = planner.store.load();
    planner.write({ ...data, plans: [...data.plans, { ...data.plans[0], id: 'copy' }] });
    planner.undo();
    expect(planner.state.plans).toHaveLength(3);
  });
});

describe('what an alternate recipe saves', () => {
  test('is the difference between the best plans with and without it', () => {
    const goals = [{ id: 'reinforcedironplate', rate: 20 }];
    const planner = plannerWith({ name: 'x', goals: [goal('reinforcedironplate', 20)] });
    const { ore } = planner.network.savings(RECIPE_BY_NAME['Pure Iron Ingot']);
    const best = solve(goals, findBestRecipes(goals, {}, { 'Pure Iron Ingot': 1 }, 'ore'));
    expect(ore).toBeGreaterThan(0);
    expect(solve(goals).ore - ore).toBe(best.ore);
    expect(planner.network.savings(RECIPE_BY_NAME['Fused Quickwire'])).toEqual({
      machines: 0,
      ore: 0,
      cost: 0,
      plans: 0,
    });
  });

  test('counts the open plan by itself, and all of them from the settings', () => {
    const recipe = RECIPE_BY_NAME['Steel Screws'];
    const plan = { name: 'x', goals: [goal('heavymodularframe', 4)] };
    const planner = plannerWith(plan, plan);
    const { machines } = planner.network.savings(recipe);
    planner.setState({ page: 'settings' });
    expect(planner.network.savings(recipe)).toMatchObject({ machines: 2 * machines, plans: 2 });
  });

  test('counts a shared plan by itself', () => {
    const planner = newPlanner();
    planner.visit({ goals: [goal('heavymodularframe', 4)] });
    expect(planner.network.savings(RECIPE_BY_NAME['Steel Screws']).machines).toBeGreaterThan(30);
  });
});

describe('a part that comes in without a recipe here', () => {
  const cardOf = (planner: Planner, id: string) => buildView(planner).chart!.cards.find((c) => c.id === id)!;

  test('asks for as much as is missing, without what other steps leave', () => {
    const planner = newPlanner({ goals: [goal('battery', 10)], bring: { silica: [] } });
    const { rate, portion } = detailsOf(planner, 'silica');
    expect(portion!.text).toBe(rate);
    portion!.type(rate);
    detailsOf(planner, 'silica').portion!.commit();
    expect(planner.state.partly).toEqual({});
  });

  test('is not called a by-product when a set amount covers all of it', () => {
    const planner = plannerWith(
      {
        name: 'A',
        goals: [goal('reinforcedironplate', 5)],
        bring: { screws: [{ from: 's' }] },
        partly: { screws: 100 },
      },
      { id: 's', name: 'S', goals: [goal('screws', 10)] },
    );
    expect(cardOf(planner, 'screws')).toMatchObject({ rate: '60', note: '50 short', isWarning: true });
    expect(detailsOf(planner, 'screws')).toMatchObject({ rate: '60', source: ' from S' });
    planner.supply.setSources('screws', []);
    planner.change({ partly: { screws: 100 } });
    expect(cardOf(planner, 'screws')).toMatchObject({ rate: '60', note: 'Not decided' });
    expect(detailsOf(planner, 'screws')).toMatchObject({ rate: '60', source: ', not decided' });
  });

  test('is not decided on the list, also when the rest is made here', () => {
    const planner = newPlanner({
      goals: [goal('reinforcedironplate', 5)],
      bring: { screws: [] },
      partly: { screws: 20 },
    });
    expect(listOf(planner).sources.find((s) => s.name === 'Screws')).toMatchObject({
      rate: '20/min',
      what: 'Not decided',
    });
  });
});

test('a part that becomes a product says that it is no longer imported', () => {
  const planner = plannerWith(
    { id: 'a', name: 'Cable', goals: [goal('cable', 30)], bring: { wire: [{ from: 'b' }] } },
    { id: 'b', name: 'Wire', goals: [goal('wire', 60)] },
  );
  const { bring } = planner.state;
  planner.change({ goals: [goal('cable', 60)] });
  expect(planner.state.toast).toBeNull();
  planner.change({ goals: [goal('cable', 60), goal('wire', 30)] });
  expect(planner.state.toast?.text).toBe('Wire is made here now and no longer imported.');
  planner.state.toast!.action!.run();
  expect(planner.state).toMatchObject({ bring, goals: [goal('cable', 60)] });
});
