import { describe, expect, test, vi } from 'vitest';
import { NODES } from '../../src/data/world';
import { extractGame } from '../../src/save/extract';
import { groupBuildings, splitGroup } from '../../src/save/group';
import { productsOf, ratesOf } from '../../src/save/rates';
import type { SavedGame } from '../../src/save/types';
import { buildView } from '../../src/view';
import { BIG_PLAN, expectSaneView, MemoryStorage, newPlanner } from '../helpers';
import { FakeSave, ref } from './fakeSave';

const iron = NODES.find((n) => n.item === 'ironore' && !n.well)!;

/** A miner that feeds plates 400 m away, screws further on that use them, and a plant that burns coal. */
const smallGame = () => {
  const save = new FakeSave();
  const { x, y } = iron;
  const miner = save.add('Build_MinerMk2', x + 0.3, y, { mCurrentPotential: 1.5 });
  const smelter = save.machine('SmelterMk1', 'IngotIron', x + 400, y);
  const plates = [0, 1].map((i) =>
    save.machine('ConstructorMk1', 'IronPlate', x + 420, y + 12 * i, { mCurrentProductionBoost: 1 + i }),
  );
  const splitter = save.add('Build_ConveyorAttachmentSplitter', x + 410, y);
  const reinforced = save.machine('AssemblerMk1', 'IronPlateReinforced', x + 900, y);
  const store = save.add('Build_StorageContainerMk1', x + 430, y);
  save.belt(miner, smelter);
  save.belt(smelter, splitter);
  plates.forEach((p, i) => save.belt(splitter, p, { out: `Output${i + 1}`, in: 'Input0' }));
  save.belt(plates[0], reinforced);
  save.belt(plates[1], store);
  save.belt(reinforced, save.add('Build_ResourceSink', x + 910, y));

  const pump = save.add('Build_WaterPump', x - 1000, y);
  const plant = save.add('Build_GeneratorCoal', x - 980, y, { mCurrentFuelClass: ref('Desc_Coal.Desc_Coal_C') });
  save.belt(pump, plant, { out: 'FGPipeConnectionFactory', in: 'FGPipeConnectionFactory' }, true);
  save.add('Build_ConstructorMk1', x, y);
  save.machine('ModdedThing', 'IronPlate', x, y);
  save.add('FGRecipeManager', 0, 0, {
    mAvailableRecipes: [
      ref('Recipe_IngotIron_C'),
      ref('X/Recipe_Alternate_Wire_1.Recipe_Alternate_Wire_1_C'),
      ref('Recipe_ConveyorBeltMk1_C'),
      ref('Recipe_ConveyorBeltMk3_C'),
      ref('Recipe_ConveyorLiftMk4_C'),
      ref('Recipe_Pipeline_C'),
      ref('Recipe_PipelineMK2_NoIndicator_C'),
      ref('Recipe_MinerMk1_C'),
    ],
  });
  return extractGame(save.parsed);
};

test('machines, miners and generators come with their recipe, and speed', () => {
  const { buildings, unlocked, best } = smallGame();
  expect(buildings.map((b) => [b.machine, b.recipe ?? b.item, b.clock])).toEqual([
    ['Miner Mk.2', 'ironore', 1.5],
    ['Smelter', 'Iron Ingot', 1],
    ['Constructor', 'Iron Plate', 1],
    ['Constructor', 'Iron Plate', 1],
    ['Assembler', 'Reinforced Iron Plate', 1],
    ['Water Extractor', 'water', 1],
    ['Coal-Powered Generator', 'Power (Coal)', 1],
  ]);
  expect(buildings[0].node).toBe(iron.index);
  expect(unlocked).toEqual(['Iron Wire']);
  expect(best).toEqual({ belt: 3, pipe: 1, miner: 1 });
});

test('belts and pipes are followed to what uses the part', () => {
  const { feeds } = smallGame();
  expect(feeds.sort((a, b) => a.from - b.from || a.to - b.to)).toEqual([
    { item: 'ironore', from: 0, to: 1 },
    { item: 'ironingot', from: 1, to: 2 },
    { item: 'ironingot', from: 1, to: 3 },
    { item: 'ironplate', from: 2, to: 4 },
    { item: 'water', from: 5, to: 6 },
  ]);
});

/** The buildings of each factory in a save, the largest first. */
const factoriesIn = ({ buildings, feeds }: SavedGame) =>
  groupBuildings(buildings, feeds).map((group) => group.map((i) => buildings[i]));

test('what stands together becomes a factory, with the miner that feeds it', () => {
  const all = factoriesIn(smallGame());
  expect(all.map((f) => [f.length, productsOf(f)[0]])).toEqual([
    [4, 'ironplate'],
    [2, 'power'],
    [1, 'reinforcedironplate'],
  ]);
  // One of the two makes double.
  expect(ratesOf(all[0]).make.ironplate).toBe(60);
  expect(ratesOf(all[1]).use).toEqual({ coal: 15, water: 45 });
});

test('trains carry parts from where they are loaded to where they are unloaded', () => {
  const save = new FakeSave();
  const station = (x: number, name: string, isLoading: boolean) => {
    const building = save.add('Build_TrainStation', x, 0);
    const dock = save.add('Build_TrainDockingStation', x + 16, 0, { mIsInLoadMode: isLoading });
    save.couple(building, dock);
    const id = save.add('FGTrainStationIdentifier', 0, 0, { mStation: ref(building), mStationName: name });
    return { dock, id };
  };
  const [here, there] = [station(0, 'Steel', true), station(3000, 'Base', false)];
  const maker = save.machine('ConstructorMk1', 'IronPlate', 40, 0);
  const user = save.machine('AssemblerMk1', 'IronPlateReinforced', 3040, 0);
  const other = save.machine('ConstructorMk1', 'Cable', 3040, 20);
  save.belt(maker, here.dock);
  save.belt(there.dock, user);
  save.belt(there.dock, other, { out: 'Output1', in: 'Input0' });
  const table = save.add('FGRailroadTimeTable', 0, 0, {
    mStops: [here, there].map((s) => ({ properties: { Station: { value: ref(s.id) } } })),
  });
  save.add('BP_Train', 0, 0, { TimeTable: ref(table), mTrainName: 'Plates' });
  const game = extractGame(save.parsed);
  expect(game.feeds).toEqual([{ item: 'ironplate', from: 0, to: 1, isByTrain: true }]);
});

test('odd objects in a save do no harm', () => {
  const save = new FakeSave();
  save.add('Build_SmelterMk1', NaN, 0, { mCurrentRecipe: 5 });
  save.add('Build_SmelterMk1', 0, 0, { mCurrentRecipe: ref('Recipe_constructor_C') });
  save.add('Build_MinerMk1', 9e6, 0, { mCurrentPotential: 'x' });
  save.add('BP_Train', 0, 0, { TimeTable: ref('nowhere') });
  save.objects.push({ typePath: '', instanceName: '' });
  expect(extractGame(save.parsed)).toMatchObject({ buildings: [], feeds: [] });
});

// ---- Taking it over in the app

const file = (name = 'game.sav') => new File(['x'], name) as never;
const uploading = () => {
  const planner = newPlanner({ ...BIG_PLAN }, new MemoryStorage());
  planner.saveImport.read = () => Promise.resolve(smallGame());
  return planner;
};

test('a save sets what is unlocked and can be built, and undo takes that back', async () => {
  const planner = uploading();
  planner.saveImport.ask();
  await planner.saveImport.open(file());
  expect(planner.state).toMatchObject({ dialog: 'import', owned: { 'Iron Wire': 1 } });
  expect(planner.state.gear).toMatchObject({ belt: 3, pipe: 1, miner: 1 });
  buildView(planner).save!.pick!.settings!.undo();
  expect(planner.state).toMatchObject({ dialog: 'import', owned: {}, gear: { belt: 0, pipe: 0, miner: 2 } });
  expect(buildView(planner).save!.pick!.settings).toBeNull();
});

test('closing the window keeps what the save has set, with a way to take it back', async () => {
  const planner = uploading();
  planner.saveImport.ask();
  await planner.saveImport.open(file());
  planner.close();
  expect(planner.state).toMatchObject({ dialog: null, owned: { 'Iron Wire': 1 } });
  planner.state.toast!.action!.run();
  expect(planner.state).toMatchObject({ owned: {}, gear: { belt: 0, pipe: 0, miner: 2 } });
});

test('a save without factories only sets what is unlocked', async () => {
  const planner = uploading();
  planner.saveImport.read = () => Promise.resolve({ ...smallGame(), buildings: [], feeds: [] });
  await planner.saveImport.open(file());
  expect(planner.state).toMatchObject({ dialog: null, importing: null, owned: { 'Iron Wire': 1 } });
  planner.state.toast!.action!.run();
  expect(planner.state.owned).toEqual({});
});

describe('picking factories from a save', () => {
  const opened = async () => {
    const planner = uploading();
    planner.saveImport.ask();
    await planner.saveImport.open(file());
    return { planner, pick: () => buildView(planner).save!.pick! };
  };
  const namesIn = ({ rows }: { rows: { name: string }[] }) => rows.map((r) => r.name);

  test('nothing is picked at first, and all of them are added in one step that can be undone', async () => {
    const { planner, pick } = await opened();
    const before = planner.store.load().plans;
    expect(pick().rows.map((r) => [r.name, r.about.replace(/.*, /, ''), r.isOn])).toEqual([
      ['Iron Plate', '4 machines', false],
      ['Power', '2 machines', false],
      ['Reinforced Iron Plate', '1 machine', false],
    ]);
    expect(pick().add).toBeNull();
    expectSaneView(planner);
    pick().all!.run();
    pick().shown!.rename('Plate works');
    expect(namesIn(pick())[0]).toBe('Plate works');
    expect(pick().addText).toBe('Add 3 factories');
    pick().add!();
    expect(planner.state).toMatchObject({ dialog: null, page: 'map' });
    const { plans } = planner.store.load();
    expect(plans.slice(0, before.length)).toEqual(before);
    expect(plans.slice(before.length).map((p) => p.name)).toEqual(['Plate works', '', '']);
    expectSaneView(planner);
    planner.state.toast!.action!.run();
    expect(planner.store.load().plans).toEqual(before);
  });

  test('the details say what goes in and out, and from which factory it comes', async () => {
    const { pick } = await opened();
    expect(pick().shown).toMatchObject({
      name: 'Iron Plate',
      outs: [{ name: 'Iron Plate', amount: '60' }],
      // The second constructor makes double, so the plan needs more than the one smelter gives.
      ins: [{ name: 'Iron Ingot', amount: '30', from: '' }],
      nodes: '1 Iron Ore',
    });
    expect(pick().shown!.machines).toContain('2 Constructors');
    pick().shown!.rename('Plate works');
    pick().rows[2].show();
    expect(pick().shown).toMatchObject({
      name: 'Reinforced Iron Plate',
      ins: [{ name: 'Iron Plate', amount: '30', from: 'Plate works' }, { name: 'Screws' }],
      nodes: '',
    });
    expect(pick().rows.map((r) => r.isOn)).toEqual([false, false, false]);
  });

  test('a factory can be looked at from the map, which stays where it is', async () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as never);
    const { planner, pick } = await opened();
    const { view } = pick().map;
    pick().map.pins[2].show();
    expect(pick().shown!.name).toBe('Reinforced Iron Plate');
    expect(pick().map.view).toEqual(view);
    planner.saveImport.map.showHome();
    await expect.poll(() => pick().map.view.k).toBeGreaterThan(view.k * 1.5);
    const { x, y } = pick().map.pins[2];
    const at = { x: pick().map.view.x + x, y: pick().map.view.y + y };
    expect(at.x).toBeGreaterThan(0);
    expect(at.x).toBeLessThan(pick().map.width);
    expect(at.y).toBeGreaterThan(0);
    expect(at.y).toBeLessThan(pick().map.height);
  });

  test('on a phone the list starts closed, and its rows open and close', async () => {
    const { planner, pick } = await opened();
    planner.setState({ width: 400, height: 800 });
    expect(pick().shown).toBeNull();
    expectSaneView(planner);
    pick().rows[1].show();
    expect(pick().shown!.name).toBe('Power');
    pick().rows[1].show();
    expect(pick().shown).toBeNull();
  });

  test('the second time, what is here already is recognized and not selected with the rest', async () => {
    const { planner, pick } = await opened();
    pick().rows[0].toggle();
    pick().add!();
    await planner.saveImport.open(file());
    expect(pick().rows.map((r) => r.twin)).toEqual(['Looks like Iron Plate', '', '']);
    expect(pick().map.known.map((f) => f.name)).toEqual(['Iron Plate, already here']);
    pick().all!.run();
    expect(pick().rows.map((r) => r.isOn)).toEqual([false, true, true]);
    expect(pick().all!.text).toBe('Select none');
  });

  test('two that belong together can be merged whatever else is picked, and split again', async () => {
    const { pick } = await opened();
    const names = namesIn(pick());
    pick().rows[1].toggle();
    pick().rows[2].toggle();
    pick().shown!.rename('Plate works');
    expect(pick().shown!.others.map((o) => o.text)).toEqual([
      expect.stringMatching(/^Reinforced Iron Plate, \d+ m$/),
      expect.stringMatching(/^Power, [\d.]+ km$/),
    ]);
    pick().shown!.merge(pick().shown!.others[0].id);
    expect(pick().rows).toMatchObject([
      { name: 'Plate works', isOn: true, isShown: true },
      { name: 'Power', isOn: true, isShown: false },
    ]);
    expect(pick().rows[0].about).toContain('5 machines');
    expect(pick().addText).toBe('Add 2 factories');
    pick().shown!.split!();
    expect(namesIn(pick()).sort()).toEqual(names.sort());
    expect(pick().rows.every((r) => r.isOn)).toBe(true);
  });
});

test('a factory comes apart at its widest gap, and each miner goes with what it feeds', () => {
  const at = (x: number, kind: 'machine' | 'miner' = 'machine') =>
    ({ kind, machine: kind === 'miner' ? 'Miner Mk.1' : 'Smelter', x, y: 0, clock: 1 }) as const;
  const miner = at(95, 'miner');
  const buildings = [at(0), at(10), at(50), at(60), at(70), miner];
  const feeds = [{ item: 'ironore', from: 5, to: 0 }];
  const all = buildings.map((_, i) => i);
  expect(splitGroup(all, buildings, feeds)).toEqual([
    [0, 1, 5],
    [2, 3, 4],
  ]);
  expect(splitGroup(all, buildings, [])).toEqual([
    [2, 3, 4, 5],
    [0, 1],
  ]);
  expect(splitGroup([0, 5], buildings, feeds), 'one machine with its miner').toBeNull();
  // With the same gap everywhere, in the middle.
  const row = [0, 10, 20, 30].map((x) => at(x));
  expect(splitGroup([0, 1, 2, 3], row, [])).toEqual(
    expect.arrayContaining([
      [0, 1],
      [2, 3],
    ]),
  );
});

test('a detected factory can be split, and its parts keep what they send each other', async () => {
  const planner = uploading();
  await planner.saveImport.open(file());
  const pick = () => buildView(planner).save!.pick!;
  pick().rows[0].toggle();
  const { view } = pick().map;
  const before = pick().rows.length;
  pick().shown!.split!();
  expect(pick().rows).toHaveLength(before + 1);
  expect(
    pick()
      .rows.slice(0, 2)
      .every((r) => r.isOn),
  ).toBe(true);
  expect(pick().map.view).toEqual(view);
  const plates = pick().rows.findIndex((r) => r.makes.includes('60 Iron Plate'));
  pick().rows[plates].show();
  expect(pick().shown!.ins).toMatchObject([{ name: 'Iron Ingot', from: 'Iron Ingot' }]);
  expectSaneView(planner);
  const [first, second] = pick().rows;
  first.show();
  pick().shown!.merge(second.id);
  expect(pick().rows).toHaveLength(before);
});

test('a save that says nothing about belts leaves what was set', async () => {
  const planner = uploading();
  const gear = { belt: 5, pipe: 2, miner: 3 as const };
  planner.setState({ gear });
  planner.saveImport.read = () => Promise.resolve({ ...smallGame(), best: { belt: 0, pipe: 0, miner: 0 } });
  await planner.saveImport.open(file());
  expect(planner.state.gear).toEqual(gear);
});

test('a file that can’t be read changes nothing and says so', async () => {
  const planner = uploading();
  const before = planner.state.goals;
  planner.saveImport.read = () => Promise.reject(new Error('Bad'));
  await planner.saveImport.open(file());
  expect(buildView(planner).save!.error).toContain("Couldn't read this save");
  await planner.saveImport.open(file('notes.txt'));
  expect(buildView(planner).save!.error).toContain('.sav');
  planner.close();
  expect(planner.state).toMatchObject({ importing: null, dialog: null, goals: before, owned: {} });
});

test('closing the window while a save is read lets go of it', async () => {
  const planner = uploading();
  let finish = null as unknown as (game: SavedGame) => void;
  planner.saveImport.read = () => new Promise((resolve) => (finish = resolve));
  planner.saveImport.ask();
  const opening = planner.saveImport.open(file());
  expect(buildView(planner).save!.isReading).toBe(true);
  planner.close();
  finish(smallGame());
  await opening;
  expect(planner.state).toMatchObject({ importing: null, owned: {} });
});

test('a save that is still being read when another world opens does not end up there', async () => {
  const planner = uploading();
  let finish = null as unknown as (game: SavedGame) => void;
  planner.saveImport.read = () => new Promise((resolve) => (finish = resolve));
  const opening = planner.saveImport.open(file());
  planner.worlds.create('Other');
  finish(smallGame());
  await opening;
  expect(planner.state.owned).toEqual({});
});

test('a well runs as fast as its pressurizer', () => {
  const well = NODES.find((n) => n.well)!;
  const save = new FakeSave();
  save.add('Build_FrackingSmasher', well.x + 30, well.y, { mCurrentPotential: 2.5 });
  save.add('Build_FrackingExtractor', well.x, well.y);
  expect(extractGame(save.parsed).buildings.map((b) => [b.item, b.clock])).toEqual([
    [well.item, 2.5],
    [well.item, 2.5],
  ]);
});

test('a well goes with its extractors to the factory that they feed', () => {
  const [first] = NODES.filter((n) => n.item === 'nitrogengas');
  const wells = NODES.filter((n) => n.item === 'nitrogengas' && Math.hypot(n.x - first.x, n.y - first.y) < 200);
  const middle = (axis: 'x' | 'y') => wells.reduce((sum, n) => sum + n[axis], 0) / wells.length;
  const save = new FakeSave();
  save.add('Build_FrackingSmasher', middle('x'), middle('y'), { mCurrentPotential: 1 });
  const blender = save.machine('Blender', 'CoolingSystem', middle('x') + 600, middle('y'));
  const ports = { out: 'FGPipeConnectionFactory', in: 'PipeInputFactory' };
  wells.forEach((n) => save.belt(save.add('Build_FrackingExtractor', n.x, n.y), blender, ports, true));
  const factories = factoriesIn(extractGame(save.parsed));
  expect(factories.map((f) => productsOf(f)[0])).toEqual(['coolingsystem']);
  expect(factories[0].map((b) => b.machine)).toContain('Resource Well Pressurizer');
});

test('a well of water counts, although the map has none', () => {
  const save = new FakeSave();
  save.add('Build_FrackingSmasher', 0, 0, { mCurrentPotential: 2 });
  const inside = save.add('Inventory', 0, 0, {
    mInventoryStacks: [
      {
        properties: {
          NumItems: { value: 50 },
          Item: { value: { itemReference: ref('Desc_Water.Desc_Water_C') } },
        },
      },
    ],
  });
  const refinery = save.machine('OilRefinery', 'AluminaSolution', 90, 0);
  const ports = { out: 'FGPipeConnectionFactory', in: 'PipeInputFactory' };
  [{ mOutputInventory: ref(inside) }, {}].forEach((more, i) =>
    save.belt(save.add('Build_FrackingExtractor', 20, 10 * i, more), refinery, ports, true),
  );
  const game = extractGame(save.parsed);
  expect(game.feeds.map((f) => f.item)).toEqual(['water', 'water']);
  const factories = factoriesIn(game);
  expect(factories).toHaveLength(1);
  expect(ratesOf(factories[0]).make.water, 'two normal ones at 200%').toBe(240);
});

test('nuclear waste is followed to where it is used', () => {
  const save = new FakeSave();
  const fuel = ref('Desc_NuclearFuelRod.Desc_NuclearFuelRod_C');
  const plant = save.add('Build_GeneratorNuclear', 0, 0, { mCurrentFuelClass: fuel });
  save.belt(plant, save.machine('Blender', 'NonFissileUranium', 500, 0));
  expect(extractGame(save.parsed).feeds).toEqual([{ item: 'uraniumwaste', from: 0, to: 1 }]);
});
