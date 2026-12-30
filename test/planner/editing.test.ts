import type { Planner } from '../../src/planner/Planner';
import { buildView } from '../../src/view';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { DEFAULT_RECIPE, RECIPE_BY_NAME, RECIPES_BY_ITEM } from '../../src/core/catalog';
import { ITEMS } from '../../src/data/recipes';
import { detailsOf, expectSaneView, goal, listOf, MemoryStorage, newPlanner, nodeOf, plannerWith } from '../helpers';

describe('typing a product amount', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const start = () => {
    const planner = plannerWith({ name: 'x', goals: [goal('motor', 4)] });
    const field = () => buildView(planner).setup.goals[0];
    /** Types and then waits long enough for it to count. */
    const type = (text: string) => {
      field().type(text);
      vi.advanceTimersByTime(2000);
    };
    return { planner, field, type, steps: planner.state.past.length };
  };

  test('a pause keeps what was typed', () => {
    const { planner, field, type } = start();
    type('12.');
    expect([field().text, planner.state.goals[0].text]).toEqual(['12.', '12']);
    field().type('12.5');
    field().commit();
    expect(planner.state.goals[0].text).toBe('12.5');
  });

  test('is one step to undo, however slowly it is typed', () => {
    const { planner, field, type, steps } = start();
    ['1', '12', '120'].forEach(type);
    field().commit();
    expect(planner.state.goals[0].text).toBe('120');
    expect(planner.state.past).toHaveLength(steps + 1);
    planner.undo();
    expect(planner.state.goals[0].text).toBe('4');
    type('9');
    field().commit();
    expect(planner.state.past).toHaveLength(steps + 1);
  });

  test('an empty or senseless amount changes nothing', () => {
    const { planner, field, type, steps } = start();
    ['', 'abc', '-3', '0'].forEach(type);
    field().commit();
    expect([field().text, planner.state.past.length]).toEqual(['4', steps]);
  });
});

describe('machines of one step', () => {
  test('keep their speed when the amount changes', () => {
    const planner = plannerWith({ name: 'x', goals: [goal('ironrod', 120)] });
    for (let i = 0; i < 4; i++) detailsOf(planner, 'ironrod').machines!.count!.fewer!();
    expect(nodeOf(planner, 'ironrod').made).toMatchObject({ count: 4, clock: 2 });
    for (const [amount, count] of [
      [60, 2],
      [240, 8],
    ]) {
      planner.change({ goals: [goal('ironrod', amount)] });
      expect(nodeOf(planner, 'ironrod').made).toMatchObject({ count, clock: 2 });
    }
  });

  test('can’t be fewer than run at full speed', () => {
    const planner = plannerWith({ name: 'x', goals: [goal('ironrod', 15)] });
    expect(detailsOf(planner, 'ironrod').machines!.count!.fewer).toBeNull();
  });
});

describe('belts that are too full', () => {
  const lanes = (planner: ReturnType<typeof newPlanner>) => {
    planner.setState({ tab: 'flow' });
    return buildView(planner).chart!.labels.map((l) => l.lanes);
  };

  test('are marked with how many it takes', () => {
    const planner = plannerWith({ name: 'x', goals: [goal('ironplate', 100)] });
    expect(lanes(planner), 'not before the player says what belts there are').toEqual([]);
    planner.setState({ gear: { belt: 1, pipe: 0, miner: 2, overlap: 0 } });
    expect(lanes(planner)).toEqual(['3 belts', '3 belts']);
    planner.setState({ gear: { belt: 3, pipe: 0, miner: 2, overlap: 0 } });
    expect(lanes(planner)).toEqual([]);
  });

  test('are marked when only the part before the branches is', () => {
    // 1,275 iron ore and 1,340 screws.
    expect(lanes(newPlanner({ gear: { belt: 6, pipe: 0, miner: 2, overlap: 0 } }))).toEqual(['2 belts', '2 belts']);
  });
});

describe('the build list', () => {
  const carried = (planner: ReturnType<typeof newPlanner>) =>
    Object.fromEntries(
      listOf(planner)
        .carry.items.filter((i) => !i.isDone)
        .map((i) => [i.name, i.amount]),
    );
  const toggle = (planner: ReturnType<typeof newPlanner>, name: string) =>
    [...listOf(planner).steps, ...listOf(planner).sources].find((s) => s.name === name)!.toggle!();
  const toggleAll = (planner: ReturnType<typeof newPlanner>) =>
    [...listOf(planner).steps, ...listOf(planner).sources]
      .filter((s) => !s.isBuilt)
      .map((s) => s.name)
      .forEach((name) => toggle(planner, name));

  test('counts what the game takes, and shrinks as machines are built', () => {
    const planner = plannerWith({ name: 'Rods', goals: [goal('ironrod', 30)] });
    // 2 constructors (2 plates, 8 cable each), 1 smelter (5 rods, 8 wire) and 1 Miner Mk.2.
    const machines = { 'Reinforced Iron Plate': '4', Cable: '16', 'Iron Rod': '5', Wire: '8' };
    const miner = {
      'Portable Miner': '2',
      'Encased Industrial Beam': '10',
      'Steel Pipe': '20',
      'Modular Frame': '10',
    };
    expect(carried(planner)).toEqual({ ...machines, ...miner });
    expect(listOf(planner).carry.summary).toBe('8 inventory slots');
    planner.setState({ carryView: 'next' });
    expect(carried(planner), 'the mine comes first').toEqual(miner);
    toggle(planner, 'Iron Ore');
    const { ironore } = planner.state.built;
    planner.setState({ carryView: 'all' });
    expect(carried(planner)).toEqual(machines);
    planner.setState({ carryView: 'next' });
    expect(carried(planner)).toEqual({ 'Iron Rod': '5', Wire: '8' });
    planner.setState({ built: { ironore, ironingot: 1, ironrod: 1 } });
    expect(carried(planner)).toEqual({ 'Reinforced Iron Plate': '2', Cable: '8' });
    planner.setState({ built: { ironore, ironingot: 1, ironrod: 2 } });
    expect(listOf(planner).carry.summary).toBe('Nothing left');
  });

  test('another kind of machine has to be built again', () => {
    const planner = plannerWith({ name: 'x', goals: [goal('ironplate', 60)] });
    toggle(planner, 'Iron Ingot');
    planner.change({ rec: { ironingot: RECIPE_BY_NAME['Pure Iron Ingot'] }, preset: 'custom' });
    const list = listOf(planner);
    expect(list.steps.find((s) => s.name === 'Iron Ingot')!.isBuilt).toBe(false);
    expect(list.carry.items.map((i) => i.name)).toContain('Motor');
  });

  test('shards for machines that stand already are still missing', () => {
    const planner = plannerWith({ name: 'y', goals: [goal('ironrod', 60)] });
    toggleAll(planner);
    expect(listOf(planner).carry.summary).toBe('Nothing left');
    planner.change({ speed: 2 });
    expect(carried(planner)).toEqual({ 'Power Shard': '6' });
    toggleAll(planner);
    expect(listOf(planner).carry.summary).toBe('Nothing left');
  });
});

describe('the list of plans', () => {
  const listOf = (planner: Planner) => buildView(planner).plans!;
  const choicesOf = (planner: Planner, row: number) => listOf(planner).rows[row].more;
  const choose = (planner: Planner, row: number, name: string) =>
    choicesOf(planner, row)
      .find((c) => c.name === name)!
      .run();

  test('a deleted plan comes back in its place', () => {
    const planner = plannerWith(
      { name: 'A', goals: [goal('wire', 1)] },
      { name: 'B', goals: [goal('cable', 1)] },
      { name: 'C', goals: [goal('motor', 1)] },
    );
    const names = () => planner.state.plans.map((p) => p.name);
    planner.library.open();
    choose(planner, 1, 'Delete');
    expect(planner.state.page).toBe('plans');
    expect(names()).toEqual(['A', 'C']);
    listOf(planner).deleted!.undo();
    expect(names()).toEqual(['A', 'B', 'C']);
  });

  test('a copy stands next to the original, without its place on the map', () => {
    const planner = plannerWith(
      { name: 'A', goals: [goal('wire', 1)], site: { x: 0, y: 0, auto: true } },
      { name: 'B', goals: [goal('cable', 1)] },
    );
    planner.library.open();
    choose(planner, 0, 'Copy');
    expect(planner.state.plans.map((p) => [p.name, !!p.site])).toEqual([
      ['A', true],
      ['A copy', false],
      ['B', false],
    ]);
  });

  test('the last plan can be deleted, and nothing takes its place', () => {
    const storage = new MemoryStorage();
    const planner = newPlanner({}, storage);
    planner.library.add([{ name: 'A', goals: [goal('wire', 1)] }], undefined);
    planner.library.open();
    choose(planner, 0, 'Delete');
    const expectNone = (p: typeof planner) => {
      expect(p.state).toMatchObject({ page: 'plans', plans: [] });
      expect(buildView(p).plans!.emptyText).toMatch(/^Nothing here yet/);
    };
    expectNone(planner);

    planner.openPage('settings');
    planner.setState({ dark: true });
    planner.library.open();
    expectNone(planner);
    const reopened = newPlanner({}, storage);
    expect(reopened.state.dark).toBe(true);
    expectNone(reopened);
  });

  test('deleting the last plan can be undone, and a new one can follow', () => {
    const planner = plannerWith({ name: 'A', goals: [goal('wire', 1)] });
    planner.library.open();
    choose(planner, 0, 'Delete');
    buildView(planner).plans!.deleted!.undo();
    expect(planner.state.plans.map((p) => p.name)).toEqual(['A']);
    choose(planner, 0, 'Delete');
    planner.library.start('cable');
    expect(planner.state.plans.map((p) => p.goals[0].id)).toEqual(['cable']);
    expect(planner.state.page).toBeNull();
  });

  test('renaming works for the open plan and for another one', () => {
    const planner = plannerWith({ name: 'A', goals: [goal('wire', 1)] }, { name: 'B', goals: [goal('cable', 1)] });
    planner.library.open();
    [0, 1].forEach((i) => {
      choose(planner, i, 'Rename');
      listOf(planner).typeName(`  New ${i} `);
      listOf(planner).finishRenaming();
    });
    planner.flush();
    expect(planner.store.load().plans.map((p) => p.name)).toEqual(['New 0', 'New 1']);
    expect(planner.planName).toBe('New 0');
  });
});

test('a shared plan is not saved until it is kept', () => {
  const planner = plannerWith({ name: 'Mine', goals: [goal('wire', 1)] });
  const names = () => planner.store.load().plans.map((p) => p.name);
  planner.visit({ name: 'Yours', goals: [goal('motor', 1)] });
  planner.change({ speed: 2 });
  planner.flush();
  expect(names()).toEqual(['Mine']);
  buildView(planner).guest!.keep();
  expect(names()).toEqual(['Mine', 'Yours']);
  expect(buildView(planner).guest).toBeNull();
});

test('undo remembers a long history, but not without end', () => {
  const planner = plannerWith({ name: 'x', goals: [goal('wire', 1)] });
  for (let i = 2; i < 400; i++) planner.change({ goals: [goal('wire', i)] });
  const { length } = planner.state.past;
  expect(length).toBeGreaterThanOrEqual(50);
  expect(length).toBeLessThan(399);
  for (let i = 0; i < length + 5; i++) planner.undo();
  expect(buildView(planner).header.undo).toBeNull();
  for (let i = 0; i < length + 5; i++) planner.redo();
  expect(planner.state.goals[0].text).toBe('399');
});

test('random recipe mixes never break the page', () => {
  let seed = 7;
  const pick = <T>(list: T[]) => list[(seed = (seed * 48271) % 2147483647) % list.length];
  const makeable = Object.keys(DEFAULT_RECIPE);
  for (let i = 0; i < 300; i++) {
    const rec = Object.fromEntries(
      Array.from({ length: 25 }, () => pick(Object.keys(RECIPES_BY_ITEM))).map((id) => [
        id,
        pick(RECIPES_BY_ITEM[id]).name,
      ]),
    );
    const planner = newPlanner({ width: pick([375, 1000, 1440]), height: 800 });
    planner.visit({ goals: [goal(pick(makeable), 5)], rec, preset: 'custom' });
    planner.setState({ open: pick(Object.keys(ITEMS)), tab: pick(['flow', 'list', 'map']) });
    expectSaneView(planner);
  }
}, 30_000);

test('on a phone, the settings of a plan fold when another one opens', () => {
  const planner = plannerWith({ name: 'A', goals: [goal('wire', 1)] }, { name: 'B', goals: [goal('cable', 1)] });
  planner.setState({ setupOpen: true });
  planner.openPlan(planner.state.plans[1].id);
  expect(planner.state.setupOpen).toBe(false);
});

test.each([
  { what: 'the miner', patch: { miner: 3 as const }, before: { miner: 2 } },
  { what: 'the speed of miners', patch: { minerSpeed: 2 }, before: { minerSpeed: 1 } },
  { what: 'the place', patch: { site: { x: 0, y: 0, auto: false }, nodes: [] }, before: { site: null } },
])('undo takes back $what, also after another tab changed the plan', ({ patch, before }) => {
  const storage = new MemoryStorage();
  const planner = newPlanner({}, storage);
  planner.library.start('cable');
  planner.flush();
  planner.change(patch);
  planner.flush();
  const other = newPlanner({}, storage);
  other.library.startRenaming(planner.state.planId, 'Renamed');
  other.library.finishRenaming();
  other.flush();
  planner.followStore();
  expect(planner.state).toMatchObject({ title: 'Renamed', ...patch });
  planner.undo();
  expect(planner.state).toMatchObject({ title: 'Renamed', ...before });
});

test('what is typed for one plan is no part of the steps of the next one', () => {
  vi.useFakeTimers();
  const planner = plannerWith({ name: 'A', goals: [goal('wire', 10)] }, { name: 'B', goals: [goal('cable', 10)] });
  const [a, b] = planner.state.plans.map((p) => p.id);
  planner.typeAmount(0, '20');
  vi.advanceTimersByTime(1000);
  planner.openPlan(b);
  planner.typeAmount(0, '30');
  vi.advanceTimersByTime(1000);
  expect(planner.canUndo).toBe(true);
  planner.undo();
  expect(planner.state.goals[0].text).toBe('10');
  planner.typeAmount(0, '40');
  planner.openPlan(a);
  expect(
    planner.state.plans.map((p) => p.goals[0].text),
    'also without a pause before leaving',
  ).toEqual(['20', '40']);
  vi.useRealTimers();
});

test('recipes that come to feed each other stay chosen, and the plan says so', () => {
  const storage = new MemoryStorage();
  const planner = newPlanner({}, storage);
  planner.library.start('plastic');
  planner.change({ goals: [goal('packagedfuel', 60), goal('concrete', 60), goal('wire', 60)] });
  const pick = (item: string, name: string) => {
    detailsOf(planner, item)
      .recipes.find((r) => r.name === name)!
      .pick();
    planner.flush();
  };
  pick('packagedfuel', 'Diluted Packaged Fuel');
  pick('concrete', 'Wet Concrete');
  pick('wire', 'Iron Wire');
  planner.supply.toggle('packagedwater', 60);
  pick('water', 'Unpackage Water');
  planner.supply.toggle('packagedwater', 60);
  expect(planner.derive().solution.loops).toBe(true);
  expect(buildView(planner).setup.alerts[0].text).toBe('Some recipes feed each other');
  buildView(planner).setup.alerts[0].go();
  expect(planner.state.open).toBe('water');
  const chosen = planner.state.rec;
  planner.flush();
  planner.change({ title: 'Fuel' });
  planner.flush();
  expect(planner.state.rec).toEqual(chosen);
  const other = newPlanner({}, storage);
  other.library.startRenaming(planner.state.planId, 'Renamed');
  other.library.finishRenaming();
  other.flush();
  planner.followStore();
  expect(planner.state).toMatchObject({ title: 'Renamed', rec: chosen });
  const { planId } = planner.state;
  planner.openPage('plans');
  planner.openPlan(planId);
  expect(planner.state.rec).toEqual(chosen);
  planner.undo();
  planner.undo();
  expect(planner.state.rec).toEqual(chosen);
  expect(planner.derive().solution.loops, 'before the last step').toBe(false);
});

test('a note that offers to undo goes away with the next drag, which is another step', () => {
  const planner = plannerWith({ name: 'A', goals: [goal('wire', 10)], site: { x: 0, y: 0, auto: true } });
  planner.map.clearPlace();
  expect(planner.state.toast?.action).toBeTruthy();
  planner.beginDrag()({ pos: { wire: { x: 100, y: 100 } } });
  expect(planner.state.toast).toBeNull();
});

test('moving a card with the arrow keys is one step to undo, until something else happens', () => {
  const planner = plannerWith({ name: 'A', goals: [goal('motor', 10)] });
  planner.setAmount(0, 25);
  buildView(planner);
  const steps = planner.state.past.length;
  for (let i = 0; i < 80; i++) {
    planner.stage.nudge('wire', 0, 1);
    buildView(planner);
  }
  expect(planner.state.past).toHaveLength(steps + 1);
  planner.stage.nudge('stator', 0, 1);
  expect(planner.state.past, 'another card').toHaveLength(steps + 2);
  planner.undo();
  planner.undo();
  expect(planner.state.pos).toEqual({});
  planner.stage.nudge('stator', 0, 1);
  expect(planner.state.past, 'after undoing').toHaveLength(steps + 1);
  planner.undo();
  planner.undo();
  expect(planner.state.goals[0].text).toBe('10');
});
