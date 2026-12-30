import { expect, test } from 'vitest';
import { NODES } from '../../src/data/world';
import { extractGame } from '../../src/save/extract';
import { readGame } from '../../src/save/readGame';
import type { SavedGame } from '../../src/save/types';
import { cleanGame } from '../../src/game/clean';
import { runningRates } from '../../src/game/running';
import { buildView } from '../../src/view';
import { expectSaneView, MemoryStorage, newPlanner } from '../helpers';
import { busy, FakeSave, ref } from './fakeSave';

const iron = NODES.find((n) => n.item === 'ironore' && !n.well)!;

/** A miner that feeds plates 400 m away, screws further on that use them, and a plant that burns coal. */
const smallGame = () => {
  const save = new FakeSave();
  const { x, y } = iron;
  const miner = save.add('Build_MinerMk2', x + 0.3, y, { mCurrentPotential: 1.5, ...busy(1) });
  const smelter = save.machine('SmelterMk1', 'IngotIron', x + 400, y, busy(0.5));
  const plates = [0, 1].map((i) =>
    save.machine('ConstructorMk1', 'IronPlate', x + 420, y + 12 * i, { ...busy(i), mCurrentProductionBoost: 1 + i }),
  );
  const splitter = save.add('Build_ConveyorAttachmentSplitter', x + 410, y);
  const reinforced = save.machine('AssemblerMk1', 'IronPlateReinforced', x + 900, y, { mIsProductionPaused: true });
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

test('machines, miners and generators come with their recipe, speed and how busy they were', () => {
  const { buildings, unlocked, best, name } = smallGame();
  expect(name).toBe('Test world');
  expect(buildings.map((b) => [b.machine, b.recipe ?? b.item ?? b.fuel, b.clock, b.uptime])).toEqual([
    ['Miner Mk.2', 'ironore', 1.5, 1],
    ['Smelter', 'Iron Ingot', 1, 0.5],
    ['Constructor', 'Iron Plate', 1, 0],
    ['Constructor', 'Iron Plate', 1, 1],
    ['Assembler', 'Reinforced Iron Plate', 1, 0],
    ['Water Extractor', 'water', 1, null],
    ['Coal-Powered Generator', 'coal', 1, null],
  ]);
  expect(buildings[0].node).toBe(iron.index);
  expect(unlocked).toEqual(['Iron Wire']);
  expect(best).toEqual({ belt: 3, pipe: 1, miner: 1 });
});

test('belts and pipes are followed to what uses the part', () => {
  const { feeds, deliveries } = smallGame();
  expect(feeds.sort((a, b) => a.from - b.from || a.to - b.to)).toEqual([
    { item: 'ironore', from: 0, to: 1 },
    { item: 'ironingot', from: 1, to: 2 },
    { item: 'ironingot', from: 1, to: 3 },
    { item: 'ironplate', from: 2, to: 4 },
    { item: 'water', from: 5, to: 6 },
  ]);
  expect(deliveries).toEqual([
    { item: 'ironplate', from: 3, to: 'storage' },
    { item: 'reinforcedironplate', from: 4, to: 'sink' },
  ]);
});

test('what stands together becomes a factory, with the miner that feeds it', () => {
  const game = readGame(smallGame());
  const { factories: all, links } = game;
  const nameOf = (id: string) => all.find((f) => f.id === id)!.name;
  expect(all.map((f) => [f.name, f.marks.length])).toEqual([
    ['Iron Plate', 4],
    ['Power plant', 2],
    ['Reinforced Iron Plate', 1],
  ]);
  expect(links.map((l) => [l.item, nameOf(l.from), nameOf(l.to)])).toEqual([
    ['ironplate', 'Iron Plate', 'Reinforced Iron Plate'],
  ]);
  expect(all[0].ends).toEqual([{ item: 'ironplate', to: 'storage' }]);
  // One of the two makes double.
  expect(runningRates(all[0].running).make.ironplate).toBe(60);
  expect(runningRates(all[1].running).use).toEqual({ coal: 15, water: 45 });
  expect(cleanGame(JSON.parse(JSON.stringify(game))), 'survives being stored').toEqual(game);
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
  expect(game.feeds).toEqual([{ item: 'ironplate', from: 0, to: 1, train: 0 }]);
  expect(game.trains).toEqual([{ name: 'Plates', stops: [0, 1] }]);
  expect(game.stations.map((s) => s.name)).toEqual(['Steel', 'Base']);
});

test('a factory keeps its id in a newer save, also when something was added', () => {
  const works = (more = false) => {
    const save = new FakeSave();
    save.machine('SmelterMk1', 'IngotIron', 0, 0);
    save.machine('ConstructorMk1', 'IronPlate', 20, 0);
    if (more) {
      save.machine('ConstructorMk1', 'IronPlate', 40, 0);
      save.machine('ConstructorMk1', 'Cable', 2000, 0);
    }
    return extractGame(save.parsed);
  };
  const before = readGame(works());
  const after = readGame(works(true), before);
  expect(after.factories).toHaveLength(2);
  expect(after.factories[0]).toMatchObject({ id: before.factories[0].id, marks: { length: 3 } });
  expect(after.factories[1].id).not.toBe(before.factories[0].id);
});

test('odd objects in a save do no harm', () => {
  const save = new FakeSave();
  save.add('Build_SmelterMk1', NaN, 0, { mCurrentRecipe: 5 });
  save.add('Build_SmelterMk1', 0, 0, { mCurrentRecipe: ref('Recipe_constructor_C') });
  save.add('Build_MinerMk1', 9e6, 0, { mCurrentPotential: 'x' });
  save.add('Build_RailroadTrack', 0, 0, { mSplineData: [null, { properties: {} }] });
  save.add('BP_Train', 0, 0, { TimeTable: ref('nowhere') });
  save.objects.push({ typePath: '', instanceName: '' });
  expect(extractGame(save.parsed)).toMatchObject({ buildings: [], tracks: [], trains: [{ stops: [] }] });
});

// ---- Uploading it in the app

const file = (name = 'game.sav') => new File(['x'], name) as never;
const uploading = () => {
  const planner = newPlanner({}, new MemoryStorage());
  planner.saveImport.read = () => Promise.resolve(smallGame());
  planner.setState({ tab: 'map' });
  return planner;
};

test('a save shows up behind the plans, and undo takes it away again', async () => {
  const planner = uploading();
  const map = () => buildView(planner).map!;
  expect(map().save!.known).toBeNull();
  map().save!.upload();
  await planner.saveImport.open(file());
  expect(planner.state).toMatchObject({ dialog: null, importing: null, owned: { 'Iron Wire': 1 } });
  expect(planner.state.gear).toMatchObject({ belt: 3, pipe: 1, miner: 1 });
  expect(planner.state.toast?.text).toBe('3 factories from your save are on the map.');
  expect(map().save!.known).toMatchObject({ name: 'Test world' });
  expect(map().pins.map((p) => p.name)).toEqual(
    expect.arrayContaining(['Iron Plate', 'Power plant', 'Reinforced Iron Plate']),
  );
  expect(planner.claims[iron.index].names).toEqual(['Iron Plate']);
  expectSaneView(planner);
  planner.state.toast!.action!.run();
  expect(planner.state).toMatchObject({ game: null, owned: {}, gear: { belt: 0, pipe: 0, miner: 2 } });
});

test('a save that says nothing about belts leaves what was set', async () => {
  const planner = uploading();
  const gear = { belt: 5, pipe: 2, miner: 3 as const, overlap: 1 };
  planner.setState({ gear });
  planner.saveImport.read = () => Promise.resolve({ ...smallGame(), best: { belt: 0, pipe: 0, miner: 0 } });
  await planner.saveImport.open(file());
  expect(planner.state.gear).toEqual(gear);
});

test('it can be removed, and stays after loading the page again until then', async () => {
  const planner = uploading();
  const storage = new MemoryStorage();
  const other = newPlanner({}, storage);
  other.saveImport.read = planner.saveImport.read;
  await other.saveImport.open(file());
  expect(newPlanner({}, storage).state.game).toEqual(other.state.game);
  other.saveImport.ask();
  buildView(other).save!.remove!();
  expect(newPlanner({}, storage).state.game).toBeNull();
  other.state.toast!.action!.run();
  expect(newPlanner({}, storage).state.game!.factories).toHaveLength(3);
});

test('a file that can’t be read changes nothing and says so', async () => {
  const planner = uploading();
  const before = planner.state.goals;
  planner.saveImport.read = () => Promise.reject(new Error('Bad'));
  await planner.saveImport.open(file());
  expect(buildView(planner).save!.error).toContain("couldn't be read");
  await planner.saveImport.open(file('notes.txt'));
  expect(buildView(planner).save!.error).toContain('.sav');
  planner.saveImport.read = () => Promise.resolve({ ...smallGame(), buildings: [] });
  await planner.saveImport.open(file());
  expect(buildView(planner).save!.error).toContain('no machines');
  planner.close();
  expect(planner.state).toMatchObject({ importing: null, game: null, dialog: null, goals: before });
});

test('one that does not fit into the browser changes nothing and says so', async () => {
  const storage = new MemoryStorage();
  const planner = newPlanner({}, storage);
  planner.flush();
  storage.limit = 500;
  planner.saveImport.read = () => Promise.resolve(smallGame());
  await planner.saveImport.open(file());
  expect(buildView(planner).save!.error).toContain("doesn't fit");
  expect(planner.state.game).toBeNull();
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
  expect(planner.state).toMatchObject({ importing: null, game: null });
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
  const { factories } = readGame(extractGame(save.parsed));
  expect(factories.map((f) => f.name)).toEqual(['Cooling System']);
  expect(factories[0].running.mining.map((m) => m.machine)).toContain('Resource Well Pressurizer');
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
  const { factories } = readGame(game);
  expect(factories).toHaveLength(1);
  expect(cleanGame(structuredClone(readGame(game)))!.factories[0].running).toEqual(factories[0].running);
  expect(runningRates(factories[0].running).make.water, 'two normal ones at 200%').toBe(240);
});

test('a small fluid buffer is storage too', () => {
  const save = new FakeSave();
  const refinery = save.machine('OilRefinery', 'AluminaSolution', 0, 0);
  save.belt(refinery, save.add('Build_PipeStorageTank', 20, 0), { out: 'PipeOutputFactory', in: 'Connection0' }, true);
  expect(extractGame(save.parsed).deliveries).toEqual([{ item: 'aluminasolution', from: 0, to: 'storage' }]);
});

test('nuclear waste is followed to where it is used', () => {
  const save = new FakeSave();
  const fuel = ref('Desc_NuclearFuelRod.Desc_NuclearFuelRod_C');
  const plant = save.add('Build_GeneratorNuclear', 0, 0, { mCurrentFuelClass: fuel });
  save.belt(plant, save.machine('Blender', 'NonFissileUranium', 500, 0));
  expect(extractGame(save.parsed).feeds).toEqual([{ item: 'uraniumwaste', from: 0, to: 1 }]);
});
