import { describe, expect, test } from 'vitest';
import { NODES } from '../../src/data/world';
import type { Game, GameFactory } from '../../src/game/types';
import { nodeOutput } from '../../src/map/siting';
import { distance } from '../../src/map/terrain';
import { extractGame } from '../../src/save/extract';
import type { SavedGame } from '../../src/save/types';
import type { UncheckedPlan } from '../../src/plan/content';
import type { Planner } from '../../src/planner/Planner';
import { STORAGE_KEY } from '../../src/store/Store';
import { buildView } from '../../src/view';
import { createContext } from '../../src/view/context';
import { buildSettings } from '../../src/view/settings';
import {
  alertsOf,
  detailsOf,
  expectSaneView,
  gameWith,
  goal,
  mapOf,
  MemoryStorage,
  minerOn,
  newPlanner,
  planById,
  standing,
} from '../helpers';
import { FakeSave } from '../save/fakeSave';

/** Nodes with no other one near, so that what is chosen can only be about them. */
const copper = NODES.filter((n) => n.item === 'copperore' && !n.well);
const lonely = copper.filter((n) => copper.every((o) => o === n || distance(o, n) > 700)).map((n) => n.index);
const [first, second] = lonely;
const near = (index: number, auto = true) => ({ x: NODES[index].x, y: NODES[index].y, auto });
const mining = (nodes: number[], clock = 1, patch: Partial<GameFactory> = {}) =>
  standing('mine', 'Copper mine', {
    at: near(nodes[0]),
    running: { groups: [], mining: nodes.map((n) => minerOn(n, clock)), generators: [] },
    ...patch,
  });
const plan = (id: string, rate: number, patch: object = {}): UncheckedPlan & { id: string; name: string } => ({
  id,
  name: id.toUpperCase(),
  goals: [goal('copperingot', rate)],
  ...patch,
});
const plannerIn = (game: Game | null, ...plans: object[]) => {
  const storage = new MemoryStorage();
  storage.setItem(STORAGE_KEY, JSON.stringify({ cur: 'a', plans, game }));
  return newPlanner({}, storage);
};
const nodesOf = (planner: Planner) => {
  mapOf(planner);
  return planner.state.nodes;
};

describe('nodes with a miner in the save', () => {
  test('are left alone if nothing is left of them, and shared if something is', () => {
    const at = { site: near(first) };
    expect(nodesOf(plannerIn(null, plan('a', 30, at)))).toEqual([first]);
    expect(nodesOf(plannerIn(gameWith([mining([first])]), plan('a', 30, at)))).not.toContain(first);
    const slow = plannerIn(gameWith([mining([first], 0.1)]), plan('a', 30, at));
    expect(nodesOf(slow)).toEqual([first]);
    expectSaneView(slow);
    const node = mapOf(slow).nodes.find((n) => n.index === first)!;
    expect(node).toMatchObject({ use: 'mined', isOn: true });
    expect(node.label).toMatch(/mined by Copper mine, .* a minute left/);
  });

  test('count only for what they really give', () => {
    const idle = mining([first]);
    idle.running.mining[0].uptime = 0;
    const planner = plannerIn(gameWith([idle]), plan('a', 30, { site: near(first) }));
    expect(planner.claims[first].names).toEqual(['Copper mine']);
    expect(planner.claims[first].used).toBeLessThanOrEqual(nodeOutput(NODES[first], 2));
  });

  test('what another plan takes counts as well', () => {
    const all = nodeOutput(NODES[first], 2);
    const other = (rate: number) => plan('b', rate, { site: near(first, false), nodes: [first] });
    const at = { site: near(first) };
    expect(nodesOf(plannerIn(null, plan('a', 30, at), other(all)))).not.toContain(first);
    expect(nodesOf(plannerIn(null, plan('a', 30, at), other(all / 4)))).toContain(first);
  });

  test('are kept for the plan they were built for, however little they give so far', () => {
    const slow = standing('s', 'Smelter', {
      at: near(first),
      running: {
        groups: [{ recipe: 'Copper Ingot', count: 4, clock: 1 }],
        mining: [minerOn(first, 0.5)],
        generators: [],
      },
    });
    const all = nodeOutput(NODES[first], 2);
    const built = plan('b', all, { site: near(first, false), nodes: [first] });
    expect(nodesOf(plannerIn(gameWith([slow]), plan('a', 30, { site: near(first) }), built))).not.toContain(first);
  });

  test('plans can be allowed to use the same nodes, but not the ones that are mined', () => {
    const all = nodeOutput(NODES[first], 2);
    const other = plan('b', all, { site: near(first, false), nodes: [first] });
    const free = plannerIn(null, plan('a', 30, { site: near(first) }), other);
    expect(nodesOf(free)).not.toContain(first);
    buildSettings(createContext(free, free.derive())).reserve.toggle();
    expect(nodesOf(free)).toEqual([first]);
    free.flush();
    expect(free.store.load().gear?.overlap).toBe(1);
    buildSettings(createContext(free, free.derive())).reserve.toggle();
    expect(nodesOf(free)).not.toContain(first);

    const mined = plannerIn(gameWith([mining([first])]), plan('a', 30, { site: near(first) }));
    mined.setState({ gear: { belt: 0, pipe: 0, miner: 2, overlap: 1 } });
    expect(nodesOf(mined)).not.toContain(first);
  });
});

test('a plan that is taken off the map gives its nodes back, and undo puts it there again', () => {
  const planner = plannerIn(null, plan('a', 30, { site: near(first, false), nodes: [first] }), plan('b', 30));
  mapOf(planner);
  mapOf(planner).panel.clearPlace();
  expect(planner.state).toMatchObject({ site: null, nodes: [] });
  expect(mapOf(planner).panel).toMatchObject({ isLooking: true });
  planner.flush();
  expect(planById(planner, 'a').site ?? null).toBeNull();
  planner.openPlan('b');
  expect(planner.claims).toEqual({});
  planner.openPlan('a');
  planner.setState({ site: near(first, false), nodes: [first] });
  mapOf(planner).panel.clearPlace();
  planner.state.toast!.action!.run();
  expect(planner.state).toMatchObject({ site: near(first, false), nodes: [first] });
});

describe('a newer save', () => {
  test('never moves a plan, says what is mined now, and offers other nodes', () => {
    const planner = plannerIn(null, plan('a', 30, { site: near(first) }));
    expect(nodesOf(planner)).toEqual([first]);
    planner.flush();
    const undo = planner.setGame(gameWith([mining([first])]));
    expect(nodesOf(planner)).toEqual([first]);
    expect(planner.state.site).toMatchObject({ ...near(first), auto: false });
    expect(mapOf(planner).panel.lead).toContain('mined by Copper mine');
    planner.map.findPlace();
    undo();
    expect(planner.state.game).toBeNull();
    expect(planner.state.site?.auto).toBe(true);
    expect(nodesOf(planner)).toEqual([first]);
  });

  test('leaves plans alone that it does not touch', () => {
    const planner = plannerIn(null, plan('a', 30, { site: near(first) }), plan('b', 30, { site: near(second) }));
    nodesOf(planner);
    planner.openPlan('b');
    nodesOf(planner);
    planner.setGame(gameWith([mining([first])]));
    expect(planById(planner, 'a').site?.auto).toBe(false);
    expect(planById(planner, 'b').site?.auto).toBe(true);
  });

  test('with the plan built in it, nothing is in its way', () => {
    const planner = plannerIn(null, plan('a', 30, { site: near(first) }));
    nodesOf(planner);
    planner.flush();
    const groups = [{ recipe: 'Copper Ingot', count: 1, clock: 1 }];
    const built = mining([first], 1, { name: 'Smelter' });
    planner.setGame(gameWith([{ ...built, running: { ...built.running, groups } }]));
    expect(nodesOf(planner)).toEqual([first]);
    expect(planner.network.builtAs(planner.network.current())?.name).toBe('Smelter');
    expect(mapOf(planner).panel.lead).toBe('This plan is built. In your save it is Smelter.');
    expect(mapOf(planner).pins).toHaveLength(1);
  });
});

describe('factories in the save', () => {
  const plates = standing('plates', 'Plates', {
    at: { x: 1000, y: 0 },
    running: { groups: [{ recipe: 'Iron Plate', count: 3, clock: 1 }], mining: [], generators: [] },
    ends: [{ item: 'ironplate', to: 'sink' }],
  });
  const frames = { id: 'a', name: 'Frames', goals: [goal('reinforcedironplate', 5)], site: { x: 0, y: 0, auto: true } };

  test('can give a plan what they have left', () => {
    const planner = plannerIn(gameWith([plates]), frames);
    detailsOf(planner, 'ironplate').supplier!.toggle();
    expect(planner.state.bring.ironplate).toEqual([{ from: 'plates' }]);
    const [row] = detailsOf(planner, 'ironplate').suppliers!.options;
    expect(row).toMatchObject({ name: 'Plates', isOn: true });
    expect(row.about).toMatch(/^in your save, 1\.0 km, makes 60/);
    expect(alertsOf(planner)).toEqual([]);
    planner.setGame(null);
    expect(alertsOf(planner).map((a) => a.note)).toEqual(['its plan is gone']);
    expectSaneView(planner);
  });

  test('show what they make when they are selected, and nothing can be changed', () => {
    const planner = plannerIn(gameWith([plates]), frames);
    mapOf(planner);
    planner.map.openFactory('plates');
    const { standing: panel } = mapOf(planner);
    expect(panel).toMatchObject({ name: 'Plates', count: '3 machines' });
    expect(panel!.makes).toMatchObject([
      { name: 'Iron Plate', amount: '60', where: 'to the AWESOME Sink', free: '60 free' },
    ]);
    expect(panel!.uses).toMatchObject([{ name: 'Iron Ingot', amount: '90' }]);
    expectSaneView(planner);
    panel!.back();
    expect(mapOf(planner).standing).toBeNull();
  });

  test('add up to the parts of the save', () => {
    const planner = plannerIn(gameWith([plates]), frames);
    planner.setState({ dialog: 'parts', openPart: 'ironplate' });
    const { rows } = buildView(planner).parts!;
    expect(rows.map((r) => r.name)).toEqual(['Iron Ingot', 'Iron Plate']);
    expect(rows[1]).toMatchObject({ made: '60', used: '0', free: '60' });
    expect(rows[1].shares.map((s) => s.name)).toEqual(['Plates']);
    planner.setState({ partQuery: 'nonsense' });
    expect(buildView(planner).parts!.emptyText).toContain('nonsense');
  });
});

test('undoing a change to a plan keeps the recipes that a save brought since', () => {
  const planner = plannerIn(null, plan('a', 30));
  planner.change({ speed: 2 });
  planner.setGame(gameWith([]), { 'Cast Screws': 1 });
  planner.undo();
  planner.flush();
  expect(planner.state.speed).toBe(1);
  expect(planner.store.load().owned).toEqual({ 'Cast Screws': 1 });
  planner.redo();
  expect(planner.state).toMatchObject({ speed: 2, owned: { 'Cast Screws': 1 } });
});

test('unlocking a recipe can still be undone after a save brought others', () => {
  const planner = plannerIn(null, plan('a', 30));
  planner.change({ owned: { 'Iron Wire': 1 } });
  planner.setGame(gameWith([]), { 'Iron Wire': 1, 'Cast Screws': 1 });
  planner.undo();
  planner.flush();
  expect(planner.store.load().owned).toEqual({ 'Cast Screws': 1 });
});

test('opening a backup next to a save adds to what is unlocked and can be built', async () => {
  const planner = newPlanner({}, new MemoryStorage());
  planner.setGame(gameWith([]), { 'Iron Wire': 1 }, { ...planner.state.gear, belt: 5, miner: 3 });
  const file = {
    plans: [plan('a', 30)],
    owned: { 'Cast Screws': 1 },
    gear: { belt: 1, pipe: 1, miner: 1, overlap: 0 },
  };
  await planner.library.openFile(new File([JSON.stringify(file)], 'plans.json'));
  planner.flush();
  expect(planner.store.load()).toMatchObject({
    owned: { 'Iron Wire': 1, 'Cast Screws': 1 },
    gear: { belt: 5, pipe: 1, miner: 3 },
  });
});

test('a save that is still being read when a group opens does not end up in the group', async () => {
  const planner = newPlanner({}, new MemoryStorage());
  let finish: (game: SavedGame) => void = () => {};
  planner.saveImport.read = () => new Promise((resolve) => (finish = resolve));
  const done = planner.saveImport.open(new File([], 'mine.sav'));
  planner.openGroup(null);
  const save = new FakeSave();
  save.machine('SmelterMk1', 'IngotIron', 0, 0);
  finish(extractGame(save.parsed));
  await done;
  expect(planner.state.game).toBeNull();
});
