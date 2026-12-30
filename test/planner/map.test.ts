import { buildView } from '../../src/view';
import { expect, test } from 'vitest';
import type { ItemId } from '../../src/types';
import { NODES } from '../../src/data/world';
import { nodeOutput } from '../../src/map/siting';
import { STORAGE_KEY } from '../../src/store/Store';
import {
  alertsOf,
  expectSaneView,
  goal,
  mapOf,
  MemoryStorage,
  newPlanner,
  plannerWith,
  shareWithOther,
} from '../helpers';

const nodesOf = (item: ItemId, count: number) => NODES.filter((n) => n.item === item).slice(0, count);
const at = (x: number, y: number, auto = true) => ({ x, y, auto });

/** A plan with nodes that were chosen by hand. */
const withNodes = (rate: number, count: number) =>
  newPlanner({
    goals: [goal('ironingot', rate)],
    site: at(0, 0, false),
    nodes: nodesOf('ironore', count).map((n) => n.index),
  });

test('the nodes follow the plan, and keep off those of other plans', () => {
  const planner = newPlanner({ goals: [goal('ironingot', 240)], site: at(-681, -1326), nodes: [] });
  buildView(planner);
  const few = planner.state.nodes.length;
  expect(few).toBeGreaterThan(0);
  // Also while another tab is open.
  planner.setState({ tab: 'flow' });
  planner.change({ goals: [goal('ironingot', 2400)] });
  buildView(planner);
  expect(planner.state.nodes.length).toBeGreaterThan(few);

  const others = planner.state.nodes.slice(0, 2);
  const other = { id: 'b', name: 'B', goals: [goal('ironingot', 1e4)], site: at(0, 0, false), nodes: others };
  planner.setState({ plans: [other as never] });
  buildView(planner);
  expect(planner.state.nodes.filter((i) => others.includes(i))).toEqual([]);
});

test('new plans start with the best miner, whatever the open plan uses', () => {
  const planner = newPlanner({ miner: 1, minerSpeed: 2.5 });
  planner.setState({ gear: { ...planner.state.gear, miner: 3 } });
  expect(planner.state.miner).toBe(1);
  planner.library.start('screws');
  expect(planner.state).toMatchObject({ miner: 3, minerSpeed: 1 });
});

test('the miner belongs to the plan and can be undone', () => {
  const planner = newPlanner({ goals: [goal('ironingot', 240)], site: at(-681, -1326) });
  mapOf(planner).panel.miners![2].pick();
  expect(planner.state.miner).toBe(3);
  planner.undo();
  expect(planner.state.miner).toBe(2);
});

test('nodes that were picked automatically are stored, so other plans keep off them', () => {
  const plan = (id: string) => ({ id, name: id, goals: [goal('ironingot', 600)], site: at(-681, -1326), nodes: [] });
  const storage = new MemoryStorage();
  storage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, cur: 'a', plans: [plan('a'), plan('b')] }));
  const planner = newPlanner({}, storage);
  buildView(planner);
  planner.openPlan('b');
  buildView(planner);
  planner.flush();
  const [a, b] = planner.store.load().plans.map((p) => p.nodes!);
  expect([a.length > 0, b.length > 0]).toEqual([true, true]);
  expect(a.filter((i) => b.includes(i))).toEqual([]);
});

const FRAMES = { id: 'x', name: 'Frames', goals: [goal('reinforcedironplate', 10)], bring: { ironplate: 'y' } };
const PLATES = { id: 'y', name: 'Plates', goals: [goal('ironplate', 50)], site: at(1000, 0) };

test('connected factories show their distance and what is short, on both ends', () => {
  const planner = plannerWith({ ...FRAMES, site: at(0, 0) }, PLATES);
  const { panel, roads } = mapOf(planner);
  expect(panel.trades).toMatchObject([{ text: 'from Plates', distance: '1.0 km', shortage: '10 a minute short' }]);
  expect(roads).toHaveLength(1);
  expectSaneView(planner);

  const unplaced = plannerWith(PLATES, FRAMES);
  expect(mapOf(unplaced).panel.trades).toMatchObject([
    { text: 'to Frames', distance: 'Not placed', shortage: '10 a minute too few' },
  ]);
});

test('a deleted supplier leaves a note', () => {
  const planner = plannerWith({ ...FRAMES, bring: { ironplate: 'y', screws: 'z' }, site: at(0, 0) }, PLATES, {
    id: 'z',
    name: 'Screws',
    goals: [goal('screws', 500)],
  });
  const data = planner.store.load();
  planner.write({ ...data, plans: data.plans.slice(0, 2) });
  expect(mapOf(planner).panel.trades.map((t) => t.text)).toEqual(['from Plates', 'from one that is gone']);
});

test('chosen nodes show what they could make, without becoming limits', () => {
  const planner = withNodes(5, 2);
  const output = nodesOf('ironore', 2).reduce((sum, n) => sum + nodeOutput(n, 2), 0);
  const makeMost = () => mapOf(planner).panel.nodeActions!.makeMost!();
  makeMost();
  expect(planner.state.dialog).toBe('limits');
  planner.close();
  expect(planner.state.have, 'closing changes nothing').toEqual({});

  makeMost();
  buildView(planner).limits!.apply();
  expect(planner.state).toMatchObject({ dialog: null, trial: null, goals: [goal('ironingot', output)] });
  expect(planner.state.have, 'nodes can change, so they are not kept').toEqual({});
  planner.undo();
  expect(planner.state.goals).toEqual([goal('ironingot', 5)]);
});

test('amounts tried out on the map stay with their plan', () => {
  const planner = withNodes(5, 1);
  mapOf(planner).panel.nodeActions!.makeMost!();
  planner.visit({ name: 'Friend', goals: [goal('ironingot', 900)] });
  expect(planner.state.trial).toBeNull();
  expect(planner.limits()).toEqual({});
});

test('a shared plan shows the nodes it was sent with until it is changed', () => {
  const planner = newPlanner();
  const sent = NODES.filter((n) => n.item === 'ironore')
    .slice(-3)
    .map((n) => n.index);
  planner.visit({ goals: [goal('ironingot', 120)], site: at(0, 0), nodes: sent });
  buildView(planner);
  expect(planner.state.nodes).toEqual(sent);
  planner.change({ site: at(100, 0) });
  buildView(planner);
  expect(planner.state.nodes).not.toEqual(sent);
  planner.undo();
  buildView(planner);
  expect(planner.state.nodes).toEqual(sent);
});

test('too few nodes chosen by hand are named on the flowchart, with a way to the map', () => {
  const planner = withNodes(5000, 1);
  planner.setState({ tab: 'flow' });
  const alert = alertsOf(planner).find((a) => a.note === 'from the nodes you picked')!;
  alert.go();
  expect(planner.state.tab).toBe('map');
});

test('a run of arrow keys moves the factory in one step to undo', () => {
  const planner = newPlanner({ goals: [goal('ironingot', 60)], site: at(1500, -400), width: 1440, height: 900 });
  // In sight at half size, near the right edge.
  planner.setState({ mapView: { k: 0.5, x: 100, y: 600 } });
  const mine = () => mapOf(planner).pins.find((p) => p.isMine)!;
  const view = mapOf(planner).view;
  mine().nudge(1, 0);
  mine().nudge(1, 0);
  mine().nudge(0, -1);
  expect(planner.state.site).toMatchObject({ x: 1540, y: -420 });
  expect(mapOf(planner).view, 'the map stays while the pin is in sight').toEqual(view);
  planner.undo();
  expect(planner.state.site).toMatchObject({ x: 1500, y: -400 });
});

test('faster miners give more per node, need fewer nodes, and can be undone', () => {
  const planner = newPlanner({ goals: [goal('ironingot', 2400)], site: at(-681, -1326) });
  const speeds = () => mapOf(planner).panel.speeds!;
  mapOf(planner);
  const { length } = planner.state.nodes;
  expect(speeds().map((s) => [s.name, s.isOn])).toEqual([
    ['100%', true],
    ['150%', false],
    ['200%', false],
    ['250%', false],
  ]);
  speeds()[3].pick();
  mapOf(planner);
  expect(planner.state.nodes.length).toBeLessThan(length);
  expect(mapOf(planner).panel.needs[0].isCovered).toBe(true);
  expect(mapOf(planner).panel.mining).toMatch(
    /^Mining takes [\d,]+ MW and \d+ power shards, running at up to 2[0-9]+%\.$/,
  );
  expectSaneView(planner);
  planner.undo();
  mapOf(planner);
  expect([planner.state.minerSpeed, planner.state.nodes.length]).toEqual([1, length]);
});

test('"Make the most" counts what faster miners give', () => {
  const planner = withNodes(5, 2);
  planner.change({ minerSpeed: 2 });
  const output = nodesOf('ironore', 2).reduce((sum, n) => sum + nodeOutput(n, 2, 2), 0);
  mapOf(planner).panel.nodeActions!.makeMost!();
  buildView(planner).limits!.apply();
  expect(planner.state.goals).toEqual([goal('ironingot', output)]);
});

test('miners count toward the power once the factory has a place', () => {
  const planner = newPlanner({ goals: [goal('ironingot', 240)] });
  const alone = planner.derive().power;
  expect(alone).toBe(planner.derive().solution.power);
  planner.openDialog('power');
  expect(buildView(planner).power!.note).toContain('once the factory is on the map');
  planner.change({ site: at(-681, -1326) });
  const { power, mining } = planner.derive();
  expect(power).toBeCloseTo(alone + mining.power, 9);
  const dialog = buildView(planner).power!;
  expect(dialog.steps.map((s) => s.name).sort()).toEqual(['Iron Ingot', 'Iron Ore']);
  expect(dialog.speeds[0].power, 'also in the preview').toBe(dialog.summary.split(',')[0]);
});

test('the miner speed travels with a shared plan, and older plans run at 100%', async () => {
  const planner = newPlanner({ goals: [goal('ironingot', 240)], site: at(0, 0), minerSpeed: 1.5 });
  buildView(planner);
  expect((await shareWithOther(planner)).state.minerSpeed).toBe(1.5);
  expect(plannerWith({ goals: [goal('ironingot', 1)] }).state.minerSpeed).toBe(1);
  expect(plannerWith({ goals: [goal('ironingot', 1)], minerSpeed: 99 }).state.minerSpeed).toBe(1);
});

test('the power preview is what each speed really takes', () => {
  const planner = newPlanner({ goals: [goal('heavymodularframe', 20)], preset: 'machines', site: at(-681, -1326) });
  planner.openDialog('power');
  const speeds = () => buildView(planner).power!.speeds;
  const promised = speeds().map((s) => s.power);
  const real = promised.map((_, i) => {
    speeds()[i].pick();
    return speeds()[i].power;
  });
  expect(real).toEqual(promised);
});

test('the build list says so when the nodes give too little', () => {
  const planner = newPlanner({
    goals: [goal('steelingot', 300)],
    site: at(0, 0, false),
    nodes: nodesOf('ironore', 1).map((n) => n.index),
  });
  planner.setState({ tab: 'list' });
  const source = (name: string) => buildView(planner).list!.sources.find((s) => s.name === name)!;
  expect(source('Iron Ore').shortage).toMatch(/short, select more nodes$/);
  expect(source('Coal').what).toBe('About 3 Miners Mk.2 at 83.3%');
  expect(source('Coal').shortage).toMatch(/^300 /);
  const { mining, power, solution } = planner.derive();
  const iron = mining.items.find((m) => m.id === 'ironore')!;
  expect(power - solution.power, 'miners without a node take no power').toBeCloseTo(iron.power, 9);

  planner.change({ goals: [goal('ironingot', 100_000)], site: at(0, 0), nodes: [] });
  expect(source('Iron Ore').shortage).toMatch(/short, not enough free nodes$/);
  expect(alertsOf(planner).some((a) => JSON.stringify(a).includes('Iron Ore'))).toBe(true);
});
