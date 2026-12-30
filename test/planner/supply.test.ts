import { buildView } from '../../src/view';
import { describe, expect, test } from 'vitest';
import { RECIPE_BY_NAME } from '../../src/core/catalog';
import { findBestRecipes } from '../../src/core/optimizer';
import { solve } from '../../src/core/solver';
import {
  alertsOf,
  alertTexts,
  deletePlan,
  detailsOf,
  editPlan,
  goal,
  newPlanner,
  nodeOf,
  planById,
  plannerWith,
} from '../helpers';

const FRAMES = { id: 'x', name: 'Frames', goals: [goal('reinforcedironplate', 10)], bring: { ironplate: 'y' } };
const PLATES = { id: 'y', name: 'Plates', goals: [goal('ironplate', 50)] };

describe('parts from another plan', () => {
  test('are counted there, and shortages are named on both sides', () => {
    const planner = plannerWith(FRAMES, PLATES);
    const [frames, plates] = planner.state.plans;
    expect(planner.state.bring.ironplate, 'links follow the new ids').toBe(plates.id);
    expect(nodeOf(planner, 'ironplate').rate).toBe(60);
    expect(alertTexts(planner)).toEqual(['Iron Plate: 10 short']);

    planner.openPlan(plates.id);
    expect(alertTexts(planner)).toEqual(['Iron Plate: 10 too few']);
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
    expect(planner.state.bring.ironplate).toBe(planner.state.plans[2].id);

    detailsOf(planner, 'screws').supplier!.toggle();
    expect(planner.state.bring.screws, 'no plan makes screws yet').toBe(true);
    detailsOf(planner, 'screws').suppliers!.start!.run();
    const started = planner.state.plans[3];
    expect(started.goals).toEqual([goal('screws', 120)]);
    expect(planner.state.bring.screws).toBe(started.id);
    expect(alertsOf(planner)).toEqual([]);
  });

  test('plans that feed each other do no harm, and a deleted supplier is named', () => {
    const planner = plannerWith(FRAMES, { ...PLATES, bring: { ironingot: 'x' } });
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
    expect(planner.state.bring.ironplate).toBe(planner.state.plans[1].id);
  });
});

describe('asking another plan for more', () => {
  test('changes it there, and undo takes that back', () => {
    const planner = plannerWith(
      { id: 'x', name: 'A', goals: [goal('reinforcedironplate', 5)], bring: { ironplate: 'z' } },
      { id: 'y', name: 'B', goals: [goal('reinforcedironplate', 5)], bring: { ironplate: 'z' } },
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

  test('undo never touches newer work in the other plan', () => {
    const planner = plannerWith(
      { id: 'x', name: 'A', goals: [goal('modularframe', 10)], bring: { reinforcedironplate: 'y' } },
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

  test('counts a shared plan by itself', () => {
    const planner = newPlanner();
    planner.visit({ goals: [goal('heavymodularframe', 4)] });
    expect(planner.network.savings(RECIPE_BY_NAME['Steel Screws']).machines).toBeGreaterThan(30);
  });
});
