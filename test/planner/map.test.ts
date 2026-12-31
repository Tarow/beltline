import { buildView } from '../../src/view';
import { describe, expect, test } from 'vitest';
import type { ItemId } from '../../src/types';
import { NODES } from '../../src/data/world';
import type { MinedItem } from '../../src/map/mining';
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

test('a plan that takes the rest of a node leaves the other one what it needs', () => {
  const node = NODES[17];
  const planner = plannerWith(
    { id: 'a', name: 'First', goals: [goal('cateriumingot', 56)] },
    { id: 'b', name: 'Second', goals: [goal('cateriumingot', 96)] },
  );
  const [a, b] = planner.state.plans.map((p) => p.id);
  const placeAtNode = (id: string) => {
    planner.openPlan(id);
    planner.map.placeNear(node);
    expect(planner.derive().nodeUse.lacks).toEqual([]);
    planner.flush();
    return planner.state.nodes;
  };
  expect(placeAtNode(a)).toEqual([17]);
  expect(placeAtNode(b)).toContain(17);
  planner.openPlan(a);
  expect(planner.derive().nodeUse.lacks).toEqual([]);
  expect(planner.state.nodes).toEqual([17]);
});

test('three plans that fit on the same nodes are not short of anything', () => {
  // These give 120, 240 and 120.
  const share = (id: string, rate: number, nodes: number[]) => ({
    id,
    name: id,
    goals: [goal('ironingot', rate)],
    site: at(0, 0, false),
    nodes,
  });
  const planner = plannerWith(share('a', 42, [209]), share('b', 91, [209, 210]), share('c', 287, [205, 209, 210]));
  planner.state.plans.forEach(({ id }) => {
    planner.openPlan(id);
    expect(planner.derive().nodeUse.lacks).toEqual([]);
  });
});

describe('a miner that two plans share', () => {
  /** What the listed miners give on normal nodes. */
  const dugUp = ({ machines, clock }: MinedItem) =>
    machines.reduce((sum, { machine, count }) => sum + count * 60 * 2 ** (Number(machine.at(-1)) - 1) * clock, 0);
  const clocks = (...plans: { rate: number; nodes: number[]; miner?: number; minerSpeed?: number }[]) => {
    const planner = plannerWith(
      ...plans.map(({ rate, ...rest }) => ({ goals: [goal('ironingot', rate)], site: at(0, 0, false), ...rest })),
    );
    return planner.state.plans.map(({ id }) => {
      planner.openPlan(id);
      const { nodeUse, mining } = planner.derive();
      expect(nodeUse.lacks).toEqual([]);
      expect(dugUp(mining.items[0])).toBeGreaterThanOrEqual(nodeUse.needs[0].rate - 1e-6);
      return Math.round(mining.items[0].clock * 1000) / 10;
    });
  };

  test('gives an old plan enough where a new one has a better miner', () => {
    const old = { rate: 200, nodes: [209], miner: 1 };
    expect(clocks(old, { rate: 30, nodes: [209], miner: 3 })[0]).toBe(95.8);
    expect(clocks({ ...old, nodes: [210] }, { rate: 30, nodes: [209, 210], miner: 3 })[0]).toBe(83.3);
  });
  test('runs as fast as both need', () => {
    expect(clocks({ rate: 56, nodes: [209] }, { rate: 30, nodes: [209] })).toEqual([71.7, 71.7]);
  });
  test('is never too slow when one of them has more nodes, which it uses up first', () => {
    expect(clocks({ rate: 125, nodes: [209, 210] }, { rate: 100, nodes: [210] })).toEqual([100, 87.5]);
  });
  test('is the better one of them, which both plans list', () => {
    expect(clocks({ rate: 50, nodes: [209] }, { rate: 180, nodes: [209], miner: 3 })).toEqual([95.8, 95.8]);
    expect(clocks({ rate: 50, nodes: [209] }, { rate: 170, nodes: [209], minerSpeed: 2 })).toEqual([183.3, 183.3]);
  });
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
  storage.setItem(STORAGE_KEY, JSON.stringify({ cur: 'a', plans: [plan('a'), plan('b')] }));
  const planner = newPlanner({}, storage);
  buildView(planner);
  planner.openPlan('b');
  buildView(planner);
  planner.flush();
  const [a, b] = planner.store.load().plans.map((p) => p.nodes);
  expect([a.length > 0, b.length > 0]).toEqual([true, true]);
  expect(a.filter((i) => b.includes(i))).toEqual([]);
});

const FRAMES = {
  id: 'x',
  name: 'Frames',
  goals: [goal('reinforcedironplate', 10)],
  bring: { ironplate: [{ from: 'y' }] },
};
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
  const planner = plannerWith(
    { ...FRAMES, bring: { ironplate: [{ from: 'y' }], screws: [{ from: 'z' }] }, site: at(0, 0) },
    PLATES,
    {
      id: 'z',
      name: 'Screws',
      goals: [goal('screws', 500)],
    },
  );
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

test('the name of the factory never hides behind its own nodes, also when the map is drawn again', () => {
  const [near, ...rest] = nodesOf('ironore', 40);
  const plans = [near, ...rest].map(({ x, y }) =>
    newPlanner({ goals: [goal('ironingot', 600)], site: at(x, y), width: 1440, height: 900 }),
  );
  plans.forEach((planner) => {
    const mine = () => mapOf(planner).pins.find((p) => p.isMine)!.isBare;
    const first = mine();
    expect([mine(), mine()]).toEqual([first, first]);
  });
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

test('"Make the most" is done once the plan makes as much as rounding allows', () => {
  const planner = withNodes(60, 1);
  const makeMost = () => mapOf(planner).panel.nodeActions!.makeMost;
  planner.change({ goals: [goal('motor', 1)] });
  planner.change({
    goals: [goal('motor', 1)],
    nodes: ['ironore', 'copperore', 'coal'].map((id) => nodesOf(id, 1)[0].index),
  });
  makeMost()!();
  buildView(planner).limits!.apply();
  expect(makeMost()).toBeNull();
});

test('"Make the most" is done once the smallest product is rounded, whatever the others could still give', () => {
  const planner = withNodes(60, 1);
  planner.change({ goals: [goal('screws', 300), goal('ironrod', 100)], nodes: [209], minerSpeed: 2.5 });
  mapOf(planner).panel.nodeActions!.makeMost!();
  buildView(planner).limits!.apply();
  expect(mapOf(planner).panel.nodeActions!.makeMost).toBeNull();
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
