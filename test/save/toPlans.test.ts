import { describe, expect, test } from 'vitest';
import { incomingOf, toTargets, unpackPlan } from '../../src/plan/content';
import { solve } from '../../src/core/solver';
import { NODES } from '../../src/data/world';
import { extractGame } from '../../src/save/extract';
import { findFactories, mergeFound } from '../../src/save/found';
import { toPlans } from '../../src/save/toPlans';
import { FakeSave, ref } from './fakeSave';

const iron = NODES.filter((n) => n.item === 'ironore' && !n.well);
const [first] = iron;
const second = iron.find((n) => n !== first && Math.hypot(n.x - first.x, n.y - first.y) > 500)!;

/** Everything in this save, as plans. */
const importAll = (save: FakeSave, usedNodes: number[] = []) => {
  const game = extractGame(save.parsed);
  return toPlans(game, findFactories(game, []), new Set(usedNodes));
};
const machinesOf = (plan: ReturnType<typeof importAll>[number]['plan'], id: string) => {
  const content = unpackPlan(plan);
  return solve(toTargets(content.goals), content.rec, incomingOf(content), content.pace).nodes[id].made!.count;
};

/** A miner that feeds two smelters and three constructors beside it. */
const plateWorks = (save = new FakeSave(), node = first, more = {}) => {
  const { x, y } = node;
  const miner = save.add('Build_MinerMk2', x, y);
  const smelters = [0, 1].map((i) => save.machine('SmelterMk1', 'IngotIron', x + 30, y + 10 * i, more));
  const plates = [0, 1].map((i) => save.machine('ConstructorMk1', 'IronPlate', x + 45, y + 10 * i, more));
  smelters.forEach((s, i) => {
    save.belt(miner, s, { out: `Output${i}`, in: 'Input0' });
    save.belt(s, plates[i]);
  });
  return { save, plates };
};

test('a factory comes with what it makes, its place, its nodes and what stands', () => {
  const [{ plan, differences }] = importAll(plateWorks().save);
  expect(plan).toMatchObject({
    name: 'Iron Plate',
    goals: [{ id: 'ironplate', text: '40' }],
    rec: {},
    bring: {},
    preset: 'standard',
    site: { x: Math.round(first.x + 37.5), y: Math.round(first.y + 5) },
    nodes: [first.index],
    miner: 2,
    minerSpeed: 1,
    built: {
      ironore: { machines: [{ machine: 'Miner Mk.2', count: 1, shards: 0 }] },
      ironingot: { recipe: 'Iron Ingot', machines: [{ machine: 'Smelter', count: 2, shards: 0 }] },
      ironplate: { recipe: 'Iron Plate', machines: [{ machine: 'Constructor', count: 2, shards: 0 }] },
    },
  });
  expect(differences).toEqual([]);
});

test('machines that were set to another speed stay as many', () => {
  const slow = importAll(plateWorks(new FakeSave(), first, { mCurrentPotential: 1 / 3 }).save)[0];
  expect(slow.plan.goals).toEqual([{ id: 'ironplate', text: '13.33' }]);
  expect(machinesOf(slow.plan, 'ironplate')).toBe(2);
  const fast = importAll(plateWorks(new FakeSave(), first, { mCurrentPotential: 2.5 }).save)[0];
  expect(machinesOf(fast.plan, 'ironplate')).toBe(2);
  expect(fast.plan.built.ironplate.machines).toEqual([{ machine: 'Constructor', count: 2, shards: 3 }]);
  // The nodes don't give that much, and the plan says so by itself.
  expect(fast.differences).toEqual([]);
});

test('the recipe that makes the most counts, and the others are a difference', () => {
  const save = new FakeSave();
  save.machine('ConstructorMk1', 'Wire', 0, 0);
  [1, 2].forEach((i) => save.machine('ConstructorMk1', 'Alternate_Wire_1', 0, 12 * i));
  const [{ plan, differences }] = importAll(save);
  expect(plan).toMatchObject({ preset: 'custom', rec: { wire: 'Iron Wire' } });
  expect(differences).toContain('Wire: only Iron Wire, not Wire');
  expect(differences.join()).toMatch(/Wire: 2 Constructors built, plan needs \d/);
});

test('somersloops and mixed miners are listed as differences', () => {
  const { save } = plateWorks(new FakeSave(), first, { mCurrentProductionBoost: 2 });
  save.add('Build_MinerMk1', first.x + 10, first.y);
  const [{ plan, differences }] = importAll(save);
  expect(plan.goals).toEqual([
    { id: 'ironplate', text: '80' },
    { id: 'ironingot', text: '60' },
  ]);
  expect(differences).toEqual([
    'Iron Ore: 2 miners built, plan needs 1',
    'Iron Ingot: 2 Smelters built, plan needs 6',
    'Iron Plate: 2 Constructors built, plan needs 4',
    'Somersloops are left out',
    'All miners are Mk.2',
  ]);
});

test('power shards that the plan needs on top are a difference', () => {
  const other = iron.find((n) => n !== first && n.purity === first.purity)!;
  const save = new FakeSave();
  [first, other].forEach(({ x, y }, i) => {
    const miner = save.add('Build_MinerMk2', x, y, { mCurrentPotential: 1 + i / 2 });
    save.belt(miner, save.add('Build_StorageContainerMk1', x + 20, y));
  });
  const game = extractGame(save.parsed);
  const all = findFactories(game, []);
  const ids = all.map((f) => f.id);
  const { found } = mergeFound(game, all, ids, []);
  // The plan has both run at 125%, which takes a shard in each.
  expect(toPlans(game, found, new Set())[0].differences).toEqual(['Iron Ore: plan needs 1 more power shard']);
});

test('miners alone are a factory if something can leave them', () => {
  const save = new FakeSave();
  save.add('Build_MinerMk2', first.x, first.y);
  const mine = save.add('Build_MinerMk2', second.x, second.y);
  save.belt(mine, save.add('Build_TrainDockingStation', second.x + 20, second.y));
  const plans = importAll(save).map(({ plan }) => plan);
  expect(plans.map((p) => [p.name, p.nodes])).toEqual([['Iron Ore', [second.index]]]);
});

test('a power plant becomes a factory that makes power', () => {
  const save = new FakeSave();
  [0, 1, 2].forEach((i) =>
    save.add('Build_GeneratorFuel', 0, 20 * i, {
      mCurrentFuelClass: ref('Desc_LiquidTurboFuel.Desc_LiquidTurboFuel_C'),
    }),
  );
  save.add('Build_GeneratorGeoThermal', 0, 60);
  const [{ plan, differences }] = importAll(save);
  expect(plan).toMatchObject({
    name: 'Power',
    goals: [{ id: 'power', text: '750' }],
    preset: 'standard',
    rec: { power: 'Power (Turbofuel)' },
    bring: { turbofuel: [] },
    built: { power: { machines: [{ machine: 'Fuel-Powered Generator', count: 3 }] } },
  });
  expect(differences).toEqual([]);
});

test('what comes from outside has no source, and raw materials wait for nodes', () => {
  const save = new FakeSave();
  save.machine('AssemblerMk1', 'IronPlateReinforced', 0, 0);
  save.machine('SmelterMk1', 'IngotIron', 0, 15);
  save.machine('ConstructorMk1', 'IronPlate', 0, 30);
  const [{ plan }] = importAll(save);
  expect(plan.bring).toEqual({ screws: [], ironplate: [] });
  expect(plan.partly, 'one constructor makes 20 of the 30').toEqual({ ironplate: 10 });
  expect(plan.nodes).toEqual([]);
});

describe('links', () => {
  const twoPlaces = () => {
    const { save, plates } = plateWorks();
    const user = save.machine('AssemblerMk1', 'IronPlateReinforced', second.x, second.y);
    plates.forEach((p, i) => save.belt(p, user, { out: 'Output0', in: `Input${i}` }));
    return save;
  };

  test('lead to the other factories that are imported with it', () => {
    const [works, user] = importAll(twoPlaces());
    expect(user.plan.bring.ironplate).toEqual([{ from: works.plan.id }]);
    expect(user.plan.bring.screws).toEqual([]);
  });

  test('stay open when the other one is left out', () => {
    const game = extractGame(twoPlaces().parsed);
    const user = findFactories(game, []).filter((f) => f.products[0] === 'reinforcedironplate');
    expect(toPlans(game, user, new Set())[0].plan.bring.ironplate).toEqual([]);
  });

  test('are gone once the two are merged', () => {
    const game = extractGame(twoPlaces().parsed);
    const all = findFactories(game, []);
    const { merged, found } = mergeFound(
      game,
      all,
      all.map((f) => f.id),
      [],
    );
    expect(found).toEqual([merged]);
    const [{ plan }] = toPlans(game, found, new Set());
    expect(plan.goals.map((g) => g.id)).toEqual(['reinforcedironplate', 'ironplate']);
    expect(Object.keys(plan.bring)).toEqual(['screws']);
  });

  test('lead to a place that only digs up ore as well', () => {
    const save = new FakeSave();
    const mine = save.add('Build_MinerMk2', first.x, first.y);
    const [near, far] = [0, 900].map((away) => save.machine('SmelterMk1', 'IngotIron', first.x + 20 + away, first.y));
    save.belt(mine, near);
    save.belt(mine, far, { out: 'Output1', in: 'Input0' });
    const [works, user] = importAll(save);
    expect(works.plan.goals.map((g) => g.id)).toEqual(['ironingot', 'ironore']);
    expect(user.plan.bring).toEqual({ ironore: [{ from: works.plan.id }] });
  });
});

test('a node that a factory here uses stays with it', () => {
  const [{ plan, differences }] = importAll(plateWorks().save, [first.index]);
  expect(plan.nodes).toEqual([]);
  expect(differences).toContain('1 node left out, already used here');
});

test('factories that make the same are named by where they are, and known ones are recognized', () => {
  const { save } = plateWorks();
  plateWorks(save, second);
  const game = extractGame(save.parsed);
  const [a, b] = findFactories(game, []);
  expect(a.name).toBe('Iron Plate');
  expect(b.name).toMatch(/^Iron Plate, [A-Z]/);
  const known = { name: 'Plates', at: { x: 0, y: 0 }, nodes: [second.index] };
  expect(
    findFactories(game, [known])
      .map((f) => f.twin)
      .sort(),
  ).toEqual(['', 'Plates']);
});
