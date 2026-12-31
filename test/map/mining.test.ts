import { expect, test } from 'vitest';
import { NODES } from '../../src/data/world';
import { planMining } from '../../src/map/mining';
import { nodeOutput } from '../../src/map/siting';
import { isBuilt, remaining, stepText, toggleBuilt } from '../../src/view/progress';
import type { MinedItem } from '../../src/map/mining';
import type { BuiltStep } from '../../src/plan/content';
import type { ViewContext } from '../../src/view/context';
import type { ItemId, MinerTier, Rates } from '../../src/types';

const pickOf = (item: ItemId, purity: number, count: number, well = false) =>
  NODES.filter((n) => n.item === item && n.purity === purity && n.well === well)
    .slice(0, count)
    .map((n) => n.index);
const plan = (item: ItemId, rate: number, nodes: number[], miner: MinerTier = 2, speed = 1) => {
  const output: Rates = {};
  nodes.forEach((i) => (output[item] = (output[item] ?? 0) + nodeOutput(NODES[i], miner, speed)));
  return planMining({ needs: [{ id: item, rate }], nodes, output, claims: {}, miner, speed, water: 0 }).items[0];
};

test('miners run as fast as the plan needs, and take power like the game says', () => {
  // Two normal nodes give 240, so 180 takes 75%.
  const mined = plan('ironore', 180, pickOf('ironore', 1, 2));
  expect(mined).toMatchObject({ clock: 0.75, isEstimate: false });
  expect(mined.machines).toMatchObject([{ machine: 'Miner Mk.2', count: 2, shards: 0 }]);
  expect(mined.power).toBeCloseTo(2 * 15 * 0.75 ** 1.321929, 6);
});

test('faster miners give more and need shards', () => {
  const [node] = pickOf('ironore', 2, 1);
  expect(nodeOutput(NODES[node], 3, 2.5)).toBe(1200);
  const mined = plan('ironore', 1200, [node], 3, 2.5);
  expect(mined.machines).toMatchObject([{ machine: 'Miner Mk.3', count: 1, shards: 3 }]);
  expect(mined.power).toBeCloseTo(45 * 2.5 ** 1.321929, 6);
});

test('too few nodes run at full speed, not faster', () => {
  expect(plan('ironore', 9999, pickOf('ironore', 1, 1), 2, 1.5).clock).toBe(1.5);
});

test('a resource well takes one pressurizer, which holds the shards', () => {
  const well = NODES.filter((n) => n.item === 'nitrogengas').map((n) => n.index);
  const first = well.filter((i) => Math.hypot(NODES[i].x - NODES[well[0]].x, NODES[i].y - NODES[well[0]].y) < 200);
  const rate = first.reduce((sum, i) => sum + nodeOutput(NODES[i], 2, 2), 0);
  const mined = plan('nitrogengas', rate, first, 2, 2);
  expect(mined.machines).toMatchObject([
    { machine: 'Resource Well Pressurizer', count: 1, shards: 2 },
    { machine: 'Resource Well Extractor', count: first.length, shards: 0 },
  ]);
  expect(mined.power).toBeCloseTo(150 * 2 ** 1.321929, 6);
  // The map has six nitrogen wells.
  expect(plan('nitrogengas', 1e5, well).machines[0].count).toBe(6);
});

test('without nodes, all are taken to be normal ones', () => {
  expect(plan('coal', 300, [])).toMatchObject({ isEstimate: true, machines: [{ machine: 'Miner Mk.2', count: 3 }] });
  expect(plan('crudeoil', 200, []).machines).toMatchObject([{ machine: 'Oil Extractor', count: 2 }]);
});

test('water comes from extractors at any shore', () => {
  const { items, power } = planMining({ needs: [], nodes: [], output: {}, claims: {}, miner: 2, speed: 2, water: 300 });
  expect(items[0]).toMatchObject({
    id: 'water',
    clock: 300 / 360,
    machines: [{ machine: 'Water Extractor', count: 3 }],
  });
  expect(power).toBeCloseTo(3 * 20 * (300 / 360) ** 1.321929, 6);
});

test('even a tiny amount takes a miner', () => {
  const mined = plan('ironore', 5e-5, []);
  expect(mined.machines[0].count).toBe(1);
  expect(Number.isFinite(mined.clock)).toBe(true);
});

const tick = (mined: MinedItem) => {
  let built: Record<ItemId, BuiltStep> = {};
  const planner = { change: (patch: { built: typeof built }) => (built = patch.built) };
  toggleBuilt({ planner, state: { built } } as unknown as ViewContext, mined);
  return { state: { built } };
};

test('what stands is counted for each kind of machine', () => {
  const mined = (pressurizers: number, extractors: number, shards = 0): MinedItem => ({
    id: 'nitrogengas',
    clock: 1,
    power: 0,
    isEstimate: false,
    machines: [
      { machine: 'Resource Well Pressurizer', count: pressurizers, shards },
      { machine: 'Resource Well Extractor', count: extractors, shards: 0 },
    ],
  });
  const state = tick(mined(1, 6));
  expect(isBuilt(state, mined(1, 6))).toBe(true);
  expect(remaining(state, mined(2, 13)).machines.map((m) => m.count)).toEqual([1, 7]);
  expect(stepText(state, mined(1, 6, 2), '')).toBe('Add 2 power shards');
});

test('extractors stay built when a well joins them, but another tier of miner does not count', () => {
  const [node] = pickOf('crudeoil', 1, 1);
  const state = tick(plan('crudeoil', 100, [node]));
  const well = pickOf('crudeoil', 1, 1, true);
  expect(remaining(state, plan('crudeoil', 160, [node, ...well])).machines).toEqual([
    { machine: 'Resource Well Pressurizer', count: 1 },
    { machine: 'Resource Well Extractor', count: 1 },
  ]);
  const ore = tick(plan('ironore', 360, []));
  expect(stepText(ore, plan('ironore', 600, []), '')).toBe('3 of 5 Miners Mk.2 built');
  expect(remaining(ore, plan('ironore', 360, [], 3)).machines[0].count).toBe(2);
});

test('each well needs its own pressurizer', () => {
  const [first] = pickOf('nitrogengas', 1, 1, true);
  const isNear = (i: number) => Math.hypot(NODES[i].x - NODES[first].x, NODES[i].y - NODES[first].y) < 200;
  const wells = NODES.filter((n) => n.item === 'nitrogengas').map((n) => n.index);
  const [here, there] = [wells.filter(isNear), wells.filter((i) => !isNear(i))];
  const state = tick(plan('nitrogengas', 60, here.slice(0, 2)));
  expect(remaining(state, plan('nitrogengas', 60, here.slice(1, 3))).machines).toEqual([
    { machine: 'Resource Well Extractor', count: 1 },
  ]);
  expect(remaining(state, plan('nitrogengas', 60, [here[0], there[0]])).machines).toEqual([
    { machine: 'Resource Well Pressurizer', count: 1 },
    { machine: 'Resource Well Extractor', count: 1 },
  ]);
});

test('a better miner does for a weaker one, but only once', () => {
  const state = { state: { built: { ironore: { machines: [{ machine: 'Miner Mk.3', count: 1, shards: 0 }] } } } };
  const missing = (...machines: string[]) =>
    remaining(state, { id: 'ironore', machines: machines.map((machine) => ({ machine, count: 1, shards: 0 })) })
      .machines;
  expect(missing('Miner Mk.2')).toEqual([]);
  expect(missing('Miner Mk.2', 'Miner Mk.3')).toEqual([{ machine: 'Miner Mk.2', count: 1 }]);
  expect(missing('Miner Mk.1', 'Miner Mk.2')).toEqual([{ machine: 'Miner Mk.1', count: 1 }]);
});
