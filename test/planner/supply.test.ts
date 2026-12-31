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
  planById,
  plannerWith,
} from '../helpers';

const FRAMES = {
  id: 'x',
  name: 'Frames',
  goals: [goal('reinforcedironplate', 10)],
  bring: { ironplate: [{ from: 'y' }] },
};
const PLATES = { id: 'y', name: 'Plates', goals: [goal('ironplate', 50)] };

describe('parts from another plan', () => {
  test('are missing in the list of plans on both sides, also once the supplier is gone', () => {
    const planner = plannerWith(FRAMES, PLATES);
    const warnings = () => {
      planner.openPage('plans');
      return buildView(planner).plans!.rows.map((r) => r.warning);
    };
    expect(warnings()).toEqual(['Lacks 10 Iron Plate', 'Other plans need 10 more Iron Plate']);
    deletePlan(planner, planner.state.plans[1].id);
    expect(warnings()).toEqual(['Lacks 60 Iron Plate']);
  });

  test('are counted there, and shortages are named on both sides', () => {
    const planner = plannerWith(FRAMES, PLATES);
    const [frames, plates] = planner.state.plans;
    expect(planner.state.bring.ironplate, 'links follow the new ids').toEqual([{ from: plates.id }]);
    expect(nodeOf(planner, 'ironplate').rate).toBe(60);
    expect(alertTexts(planner)).toEqual(['Iron Plate: 10 short']);

    planner.openPlan(plates.id);
    expect(alertTexts(planner)).toEqual(['Other plans need 10 more Iron Plate']);
    const { customers } = detailsOf(planner, 'ironplate');
    expect(customers!.rows).toMatchObject([{ name: 'Frames', amount: '60' }]);
    customers!.raise!.run();
    expect(planner.state.goals[0].text).toBe('60');
    expect(alertsOf(planner)).toEqual([]);
    expect(detailsOf(planner, 'ironplate').customers!.note).toBe('All of it used');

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
    expect(planner.state.bring.screws, 'no plan makes screws yet').toBe(true);
    detailsOf(planner, 'screws').suppliers!.start!.run();
    const started = planner.state.plans[3];
    expect(started.goals).toEqual([goal('screws', 120)]);
    expect(planner.state.bring.screws).toEqual([{ from: started.id }]);
    expect(alertsOf(planner)).toEqual([]);
  });

  test('plans that feed each other do no harm, and a deleted supplier is named', () => {
    const planner = plannerWith(FRAMES, { ...PLATES, bring: { ironingot: [{ from: 'x' }] } });
    buildView(planner);
    deletePlan(planner, planner.state.plans[1].id);
    expect(alertsOf(planner).map((a) => a.note)).toEqual(['its plan is gone']);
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

describe('asking another plan for more', () => {
  test('changes it there, and undo takes that back', () => {
    const planner = plannerWith(
      { id: 'x', name: 'A', goals: [goal('reinforcedironplate', 5)], bring: { ironplate: [{ from: 'z' }] } },
      { id: 'y', name: 'B', goals: [goal('reinforcedironplate', 5)], bring: { ironplate: [{ from: 'z' }] } },
      { id: 'z', name: 'Plates', goals: [goal('ironrod', 10)] },
    );
    const supplier = planner.state.plans[2].id;
    const goals = () => planById(planner, supplier).goals;
    expect(alertTexts(planner), 'only what this plan misses').toEqual(['Iron Plate: 30 short']);
    detailsOf(planner, 'ironplate').suppliers!.order!.run();
    expect(goals()[1]).toEqual(goal('ironplate', 60));
    expect(alertsOf(planner)).toEqual([]);
    planner.undo();
    expect(goals()).toHaveLength(1);
    planner.redo();
    expect(goals()).toHaveLength(2);
    planner.undo();

    planner.openPlan(supplier);
    alertsOf(planner)[0].go();
    expect(planner.state.goals[1].text).toBe('60');
    expect(alertsOf(planner)).toEqual([]);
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

  test('covers what is short, also of a part that comes out as a by-product', () => {
    const plastic = { id: 'x', name: 'Plastic', goals: [goal('plastic', 20)] };
    const coke = {
      id: 'y',
      name: 'Coke',
      goals: [goal('petroleumcoke', 60)],
      bring: { heavyoilresidue: [{ from: 'x' }] },
    };
    const maker = plannerWith(plastic, coke);
    const customers = () => detailsOf(maker, 'heavyoilresidue').customers!;
    expect(customers().note).toBe('10 a minute too few');
    customers().raise!.run();
    expect(customers().note).toBe('All of it used');

    const taker = plannerWith(coke, plastic);
    const suppliers = () => detailsOf(taker, 'heavyoilresidue').suppliers!;
    expect(suppliers().total!.text).toBe('10 of 20 covered');
    suppliers().order!.run();
    expect(suppliers().total!.text).toBe('20 of 20 covered');
  });

  test('undo never touches newer work in the other plan', () => {
    const planner = plannerWith(
      { id: 'x', name: 'A', goals: [goal('modularframe', 10)], bring: { reinforcedironplate: [{ from: 'y' }] } },
      { id: 'y', name: 'Plates', goals: [goal('reinforcedironplate', 5)] },
    );
    const { id } = planner.state.plans[1];
    const plates = () => planById(planner, id);
    detailsOf(planner, 'reinforcedironplate').suppliers!.order!.run();
    expect(plates().goals[0].text).toBe('15');
    editPlan(planner, id, (p) => ({ ...p, name: 'North', goals: [...p.goals, goal('cable', 9)] }));
    planner.undo();
    expect(plates()).toMatchObject({ name: 'North', goals: [{ text: '5' }, { text: '9' }] });

    planner.redo();
    deletePlan(planner, id);
    planner.undo();
    planner.redo();
    expect(planner.state.plans, 'a deleted plan stays deleted').toHaveLength(1);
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
    const planner = newPlanner({ goals: [goal('battery', 10)], bring: { silica: true } });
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
    expect(detailsOf(planner, 'screws')).toMatchObject({ rate: '60', source: 'a minute, from S' });
    planner.supply.setSource('screws', true);
    planner.change({ partly: { screws: 100 } });
    expect(cardOf(planner, 'screws')).toMatchObject({ rate: '60', note: 'Brought in' });
    expect(detailsOf(planner, 'screws')).toMatchObject({ rate: '60', source: 'a minute, brought in' });
  });

  test('is called brought in on the list, also when the rest is made here', () => {
    const planner = newPlanner({
      goals: [goal('reinforcedironplate', 5)],
      bring: { screws: true },
      partly: { screws: 20 },
    });
    expect(listOf(planner).sources.find((s) => s.name === 'Screws')).toMatchObject({
      rate: '20/min',
      what: 'Brought in',
    });
  });
});

test('a part that becomes a product says that it is no longer brought in', () => {
  const planner = plannerWith(
    { id: 'a', name: 'Cable', goals: [goal('cable', 30)], bring: { wire: [{ from: 'b' }] } },
    { id: 'b', name: 'Wire', goals: [goal('wire', 60)] },
  );
  const { bring } = planner.state;
  planner.change({ goals: [goal('cable', 60)] });
  expect(planner.state.toast).toBeNull();
  planner.change({ goals: [goal('cable', 60), goal('wire', 30)] });
  expect(planner.state.toast?.text).toBe('Wire is made here now and no longer brought in.');
  planner.state.toast!.action!.run();
  expect(planner.state).toMatchObject({ bring, goals: [goal('cable', 60)] });
});
