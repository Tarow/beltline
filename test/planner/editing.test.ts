import { CARD_HEIGHT } from '../../src/chart/layout';
import type { Planner } from '../../src/planner/Planner';
import { buildView } from '../../src/view';
import { MAX_NAME } from '../../src/plan/content';
import { STORAGE_KEY } from '../../src/store/Store';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { DEFAULT_RECIPE, RECIPE_BY_NAME, RECIPES_BY_ITEM } from '../../src/core/catalog';
import { ITEMS } from '../../src/data/recipes';
import { NODES } from '../../src/data/world';
import {
  deletePlan,
  detailsOf,
  expectSaneView,
  goal,
  listOf,
  MemoryStorage,
  newPlanner,
  nodeOf,
  plannerWith,
  BIG_PLAN,
} from '../helpers';

describe('typing a product amount', () => {
  beforeEach(() => void vi.useFakeTimers());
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
    expect(lanes(newPlanner({ ...BIG_PLAN, gear: { belt: 6, pipe: 0, miner: 2, overlap: 0 } }))).toEqual([
      '2 belts',
      '2 belts',
    ]);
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
    const ironingot = { recipe: 'Iron Ingot', machines: [{ machine: 'Smelter', count: 1, shards: 0 }] };
    const rods = (n: number) => ({ recipe: 'Iron Rod', machines: [{ machine: 'Constructor', count: n, shards: 0 }] });
    planner.setState({ built: { ironore, ironingot, ironrod: rods(1) } });
    expect(carried(planner)).toEqual({ 'Reinforced Iron Plate': '2', Cable: '8' });
    planner.setState({ built: { ironore, ironingot, ironrod: rods(2) } });
    expect(listOf(planner).carry.summary).toBe('Nothing left');
  });

  describe('miners that stand', () => {
    const oreOf = (planner: Planner) => listOf(planner).sources.find((s) => s.name === 'Iron Ore')!;
    const iron = (rate: number) => ({ goals: [goal('ironingot', rate)] });

    test('are kept when the plan grows', () => {
      const planner = plannerWith({ name: 'x', ...iron(60), site: { x: 3275, y: -1501, auto: true } });
      const [node] = (listOf(planner), planner.state.nodes);
      toggle(planner, 'Iron Ore');
      planner.change(iron(75));
      expect(oreOf(planner)).toMatchObject({ isBuilt: false, what: '1 of 2 Miners Mk.2 built' });
      expect(planner.state.nodes).toContain(node);
    });
    test('are left behind when the plan moves, and undo brings them back', () => {
      const planner = plannerWith({ name: 'x', ...iron(60), site: { x: 3275, y: -1501, auto: true } });
      toggle(planner, 'Iron Ore');
      planner.map.place({ x: 0, y: 0 });
      expect(oreOf(planner).isBuilt).toBe(false);
      planner.undo();
      expect(oreOf(planner).isBuilt).toBe(true);
    });
    test('keep their node when the plan makes less for a while, also if another plan shares it', () => {
      const plan = (rate: number, x: number, nodes: number[]) => ({
        name: '',
        goals: [goal('cateriumingot', rate)],
        site: { x, y: -1000, auto: true },
        nodes,
        built: { cateriumore: { machines: [{ machine: 'Miner Mk.2', count: 6, shards: 0, nodes }] } },
      });
      const planner = plannerWith(plan(270, -88, [17, 19, 22, 23, 24, 26]), plan(290, -68, [18, 26, 27, 28, 29, 30]));
      const isDone = () => listOf(planner).sources[0].isBuilt;
      const make = (rate: number) => {
        planner.change({ goals: [goal('cateriumingot', rate)] });
        planner.derive();
        planner.flush();
      };
      expect(isDone()).toBe(true);
      make(81);
      make(270);
      expect(isDone()).toBe(true);
      make(81);
      planner.undo();
      expect(isDone()).toBe(true);
    });
    test('do not count on other nodes', () => {
      const planner = plannerWith({ name: 'x', ...iron(60), site: { x: 0, y: 0, auto: false }, nodes: [209] });
      toggle(planner, 'Iron Ore');
      expect(oreOf(planner).isBuilt).toBe(true);
      planner.change({ nodes: [210] });
      expect(oreOf(planner)).toMatchObject({ isBuilt: false, what: '1 Miner Mk.2 at 50%' });
      planner.change({ nodes: [209, 210] });
      expect(oreOf(planner).what).toBe('1 of 2 Miners Mk.2 built');
    });
    test('are kept when another plan makes room or takes from the same node', () => {
      const { x, y } = NODES[201];
      const site = { x: x + 60, y: y + 60, auto: true };
      const planner = plannerWith({ name: 'Other', ...iron(480), site }, { name: 'Mine', ...iron(200), site });
      const [other, mine] = planner.state.plans.map((p) => p.id);
      planner.openPlan(other);
      planner.derive();
      planner.openPlan(mine);
      toggle(planner, 'Iron Ore');
      const { nodes } = planner.state;
      deletePlan(planner, other);
      planner.openPlan(mine);
      expect(oreOf(planner).isBuilt).toBe(true);
      planner.library.add([{ name: 'New', ...iron(20), site: { ...site, auto: false }, nodes: [nodes[0]] }]);
      planner.openPlan(mine);
      expect(oreOf(planner).isBuilt).toBe(true);
      planner.flush();
      expect(planner.state.nodes).toEqual(nodes);
    });
    test.each([2, 3])('are where the plan was first placed, even if a Mk.%i was ticked before', (miner) => {
      const planner = plannerWith({ name: 'x', ...iron(60), miner });
      toggle(planner, 'Iron Ore');
      planner.change({ miner: 2 });
      planner.map.place({ x: 3275, y: -1501 });
      expect(oreOf(planner).isBuilt).toBe(true);
      planner.map.place({ x: 0, y: 0 });
      expect(oreOf(planner).isBuilt).toBe(false);
    });
    test('only bring along the power shards that are in them', () => {
      const [a, b, c] = NODES.filter((n) => n.item === 'ironore' && n.purity === 1).map((n) => n.index);
      const fast = { ...iron(600), minerSpeed: 2.5, site: { x: 0, y: 0, auto: false }, nodes: [a, b] };
      const planner = plannerWith({ name: 'x', ...fast });
      toggle(planner, 'Iron Ore');
      planner.change({ nodes: [a, c] });
      expect(carried(planner)['Power Shard']).toBe('3');
    });
    test('do for a weaker one as well', () => {
      const planner = plannerWith({ name: 'x', ...iron(300), miner: 3 });
      toggle(planner, 'Iron Ore');
      planner.change({ miner: 2, ...iron(240) });
      expect(oreOf(planner).isBuilt).toBe(true);
      planner.change(iron(360));
      expect(oreOf(planner).what).toBe('2 of 3 Miners Mk.2 built');
    });
  });

  test('another kind of machine has to be built again', () => {
    const planner = plannerWith({ name: 'x', goals: [goal('ironplate', 60)] });
    toggle(planner, 'Iron Ingot');
    planner.change({ rec: { ironingot: RECIPE_BY_NAME['Pure Iron Ingot'] }, preset: 'custom' });
    const list = listOf(planner);
    expect(list.steps.find((s) => s.name === 'Iron Ingot')!.isBuilt).toBe(false);
    expect(list.carry.items.map((i) => i.name)).toContain('Motor');
  });

  test('the same machine with another recipe is not done, but nothing has to be carried for it', () => {
    const planner = plannerWith({ name: 'x', goals: [goal('screws', 40)] });
    toggleAll(planner);
    planner.change({ rec: { screws: RECIPE_BY_NAME['Cast Screws'] }, preset: 'custom' });
    const { steps, carry } = listOf(planner);
    expect(steps.find((s) => s.name === 'Screws')).toMatchObject({ isBuilt: false, what: 'Switch to Cast Screws' });
    expect(carry.items.find((i) => i.name === 'Reinforced Iron Plate')).toMatchObject({ isDone: true });
    toggle(planner, 'Screws');
    expect(listOf(planner).steps.find((s) => s.name === 'Screws')!.isBuilt).toBe(true);
  });

  test('a step that lacks machines as well still says that its recipe changed', () => {
    const planner = plannerWith({ name: 'x', goals: [goal('screws', 50)] });
    planner.change({ rec: { screws: RECIPE_BY_NAME['Cast Screws'] }, preset: 'custom' });
    toggleAll(planner);
    planner.change({ rec: {} });
    const { what } = listOf(planner).steps.find((s) => s.name === 'Screws')!;
    expect(what).toBe('1 of 2 Constructors built, switch to Screws');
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
    planner.openPage('plans');
    choose(planner, 1, 'Delete');
    expect(planner.state.page).toBe('plans');
    expect(names()).toEqual(['A', 'C']);
    listOf(planner).deleted!.undo();
    expect(names()).toEqual(['A', 'B', 'C']);
  });

  test('a deleted plan can still come back after a look at another one, but not in another group', () => {
    const planner = plannerWith({ name: 'A', goals: [goal('wire', 1)] }, { name: 'B', goals: [goal('cable', 1)] });
    planner.openPage('plans');
    choose(planner, 1, 'Delete');
    planner.openPlan(planner.state.plans[0].id);
    planner.openPage('plans');
    listOf(planner).deleted!.undo();
    expect(planner.state.plans.map((p) => p.name)).toEqual(['A', 'B']);

    choose(planner, 1, 'Delete');
    const { plan } = planner.state.deleted!;
    const data = planner.store.load();
    planner.write({ ...data, plans: [...data.plans, plan] });
    expect(listOf(planner).deleted, 'someone else brought it back').toBeNull();

    choose(planner, 1, 'Delete');
    planner.openGroup(null);
    expect(listOf(planner).deleted).toBeNull();
  });

  test('a copy stands next to the original, without its place on the map or what is built', () => {
    const planner = plannerWith(
      { name: 'A', goals: [goal('wire', 1)], site: { x: 0, y: 0, auto: true } },
      { name: 'B', goals: [goal('cable', 1)] },
    );
    planner.change({ built: { wire: { machines: [{ machine: 'Constructor', count: 1, shards: 0 }] } } });
    planner.openPage('plans');
    choose(planner, 0, 'Copy');
    expect(planner.state.plans.map((p) => [p.name, !!p.site])).toEqual([
      ['A', true],
      ['A copy', false],
      ['B', false],
    ]);
    expect(planner.state.plans.map((p) => Object.keys(p.built))).toEqual([['wire'], [], []]);
  });

  test('nothing is added once the last plan was deleted, also when plans come back', () => {
    const storage = new MemoryStorage();
    const planner = newPlanner({}, storage);
    const names = () => planner.store.load().plans.map((p) => p.name);
    planner.library.add([{ name: 'A', goals: [goal('wire', 1)] }]);
    planner.openPage('plans');
    choose(planner, 0, 'Delete');
    listOf(planner).deleted!.undo();
    planner.setState({ dark: true });
    planner.flush();
    planner.openPage('settings');
    planner.openPage('plans');
    expect(names()).toEqual(['A']);
    expect(planner.store.load().dark).toBe(true);

    choose(planner, 0, 'Delete');
    newPlanner({}, storage).library.add([{ name: 'From another tab', goals: [goal('cable', 1)] }]);
    planner.followStore();
    planner.openPage('plans');
    expect(names()).toEqual(['From another tab']);
  });

  test('the last plan can be deleted, and nothing takes its place', () => {
    const storage = new MemoryStorage();
    const planner = newPlanner({}, storage);
    planner.library.add([{ name: 'A', goals: [goal('wire', 1)] }]);
    planner.openPage('plans');
    choose(planner, 0, 'Delete');
    const expectNone = (p: typeof planner) => {
      expect(p.state).toMatchObject({ page: 'plans', plans: [] });
      expect(buildView(p).plans!.first, 'asks what to make').not.toBeNull();
    };
    expectNone(planner);

    planner.openPage('settings');
    planner.setState({ dark: true });
    planner.openPage('plans');
    expectNone(planner);
    const reopened = newPlanner({}, storage);
    expect(reopened.state.dark).toBe(true);
    expectNone(reopened);
  });

  test('deleting the last plan can be undone, and a new one can follow', () => {
    const planner = plannerWith({ name: 'A', goals: [goal('wire', 1)] });
    planner.openPage('plans');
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
    planner.openPage('plans');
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

test('a plan that is back already keeps its changes when it is brought back once more', () => {
  const storage = new MemoryStorage();
  const here = newPlanner({}, storage);
  here.library.start('cable');
  const id = here.state.planId;
  here.library.start('wire');
  here.openPlan(id);
  const there = newPlanner({}, storage);
  there.openPage('plans');
  there.library.remove(id, 'Cable');
  here.followStore();
  there.library.restore();
  there.openPlan(id);
  there.change({ goals: [goal('cable', 777)] });
  there.flush();
  here.followStore();
  here.state.toast!.action!.run();
  expect(here.state.planId).toBe(id);
  expect(here.state.goals).toEqual([goal('cable', 777)]);
  expect(here.store.load().plans.filter((p) => p.id === id)).toMatchObject([{ goals: [goal('cable', 777)] }]);
});

test('what is unlocked and set while a plan from a link is open stays', () => {
  const planner = plannerWith({ name: 'Mine', goals: [goal('wire', 1)] });
  planner.visit({ name: 'Yours', goals: [goal('motor', 1)] });
  const gear = { ...planner.state.gear, belt: 3 };
  planner.setState({ owned: { 'Iron Wire': 1 }, gear });
  planner.leave();
  expect(planner.state).toMatchObject({ title: 'Mine', owned: { 'Iron Wire': 1 }, gear });
  expect(planner.store.load()).toMatchObject({ owned: { 'Iron Wire': 1 }, gear });
});

test('a shared plan is not saved until it is kept', () => {
  const planner = plannerWith({ name: 'Mine', goals: [goal('wire', 1)] });
  const names = () => planner.store.load().plans.map((p) => p.name);
  planner.visit({ name: 'Yours'.padEnd(90, '!'), goals: [goal('motor', 1)] });
  expect(planner.state.title).toHaveLength(MAX_NAME);
  planner.setState({ title: 'Yours' });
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

test('the open card stays in sight when the chart is laid out again', () => {
  const planner = newPlanner({ ...BIG_PLAN, width: 1280, height: 710 });
  const top = () => {
    const { view, cards } = (buildView(planner), planner.stage.frame);
    return view.y + (cards.reinforcedironplate.y - CARD_HEIGHT / 2) * view.k;
  };
  detailsOf(planner, 'reinforcedironplate');
  expect(top()).toBeGreaterThanOrEqual(16);
  planner.change({ bring: { reinforcedironplate: true } });
  expect(top()).toBeGreaterThanOrEqual(16);
});

test('the buttons keep an amount within what can be planned', () => {
  const planner = plannerWith({ name: 'A', goals: [goal('wire', 100_000)] });
  buildView(planner).setup.goals[0].more();
  expect(planner.state.goals).toEqual([goal('wire', 100_000)]);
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

test('what another tab saved while the storage was full here is kept', () => {
  const storage = new MemoryStorage();
  const planner = newPlanner({}, storage);
  planner.library.add(['A', 'B', 'C'].map((name) => ({ name, goals: [goal('wire', 1)] })));
  const [a, b, c] = planner.state.plans;
  planner.openPlan(a.id);
  const other = newPlanner({}, storage);
  storage.limit = storage.getItem(STORAGE_KEY)!.length;
  planner.change({ have: { copperore: 60 } });
  planner.flush();
  expect(planner.state.saveFailing).toBe(true);

  other.library.remove(c.id, 'C');
  other.openPlan(b.id);
  other.change({ goals: [goal('cable', 7)] });
  other.flush();
  planner.followStore();
  storage.limit = Infinity;
  planner.change({ goals: [goal('wire', 5)] });
  planner.flush();
  expect(planner.store.failing).toBe(false);
  expect(planner.store.load().plans.map((p) => [p.name, p.goals, p.have])).toEqual([
    ['A', [goal('wire', 5)], { copperore: 60 }],
    ['B', [goal('cable', 7)], {}],
  ]);
});
