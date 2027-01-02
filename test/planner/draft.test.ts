import { beforeEach, expect, test } from 'vitest';
import { buildView } from '../../src/view';
import { goal, listOf, MemoryStorage, newPlanner, planById, keepWorld } from '../helpers';
import type { Planner } from '../../src/planner/Planner';

const OIL = { id: 'oil', name: 'Oil Field', goals: [goal('crudeoil', 400)], site: { x: -1500, y: 0 } };
const FUEL = {
  id: 'fuel',
  name: 'Fuel Works',
  goals: [goal('turbofuel', 100)],
  site: { x: -1200, y: 200 },
  bring: { crudeoil: [{ from: 'oil' }] },
};
const PACKAGING = {
  id: 'pack',
  name: 'Packaging',
  goals: [goal('packagedturbofuel', 80)],
  site: { x: -900, y: 300 },
  bring: { turbofuel: [{ from: 'fuel' }] },
};

let storage: MemoryStorage;
let planner: Planner;
const open = (plans: object[] = [FUEL, OIL, PACKAGING]) => {
  storage = new MemoryStorage();
  keepWorld(storage, { cur: 'fuel', plans });
  return newPlanner({}, storage);
};
beforeEach(() => {
  planner = open();
});

const make = (amount: number) => planner.change({ goals: [goal('turbofuel', amount)] });
const setup = () => buildView(planner).setup;
const rowOf = (rows: ReturnType<typeof setup>['ins'], name: string) => rows.find((r) => r.name === name);
const freeOil = () => planner.network.flows().free('oil', 'crudeoil');
const rowInList = (name: string) => buildView(planner).plans!.factories.find((f) => f.name === name)!;

test('a change to a factory is a draft that shows how it was', () => {
  expect(setup().draft).toBeNull();
  expect(rowOf(setup().ins, 'Crude Oil')).toMatchObject({
    amount: '180',
    available: '',
    was: '',
    note: 'Oil Field, 360 m, 220 left',
  });

  make(200);
  const { ins, outs, goals, was, draft } = setup();
  expect(draft).not.toBeNull();
  expect(goals[0].was).toBe('100');
  expect(rowOf(ins, 'Crude Oil')).toMatchObject({
    amount: '360',
    available: '',
    was: '180',
    note: 'Oil Field, 360 m, 40 left',
  });
  expect(rowOf(ins, 'Coal')).toMatchObject({ amount: '160', was: '80' });
  expect(rowOf(outs, 'Turbofuel')).toMatchObject({ amount: '200', was: '100', note: '80 to Packaging, 120 free' });
  expect(rowOf(outs, 'Polymer Resin')).toMatchObject({ amount: '180', was: '90', note: 'Left over' });
  expect(was).toEqual({ machines: '13', power: '289', ore: '160' });
  const list = listOf(planner);
  expect(list.steps.find((s) => s.name === 'Fuel')).toMatchObject({ what: '3 → 6 Refineries', was: '120' });
});

test('everything else goes by the kept version, until the draft is kept', () => {
  make(200);
  planner.openPage('plans');
  expect(rowInList('Fuel Works')).toMatchObject({ products: '100 Turbofuel', isDraft: true });
  expect(freeOil()).toBe(220);
  planner.openPlan('oil');
  expect(freeOil()).toBe(220);

  planner.openPlan('fuel');
  expect(setup().goals[0].text).toBe('200');
  setup().draft!.keep();
  expect(setup().draft).toBeNull();
  expect(rowOf(setup().ins, 'Crude Oil')!.was).toBe('');
  planner.openPlan('oil');
  expect(freeOil()).toBe(40);
});

test('discarding goes back to the kept version, also after another visit', () => {
  make(200);
  planner.change({ bring: {}, miner: 3 });
  planner.flush();
  planner = newPlanner({}, storage);
  expect(planner.canUndo).toBe(false);
  setup().draft!.discard();
  expect(planner.state).toMatchObject({ goals: [goal('turbofuel', 100)], bring: FUEL.bring, miner: 2 });
  expect(setup().draft).toBeNull();
  expect(planner.state.toast).toBeNull();
  planner.undo();
  expect(planner.state).toMatchObject({ goals: [goal('turbofuel', 200)], bring: {}, miner: 3 });
  expect(setup().draft).not.toBeNull();
});

test('keeping can be undone', () => {
  make(200);
  setup().draft!.keep();
  expect(planner.state.toast).toBeNull();
  planner.undo();
  expect(setup().draft).not.toBeNull();
  setup().draft!.discard();
  expect(setup().goals[0].text).toBe('100');
});

test('changing everything back ends the draft', () => {
  make(200);
  make(100);
  expect(setup().draft).toBeNull();
});

test('the name, the place, the cards and what is built are no part of the draft', () => {
  listOf(planner).buildAll!();
  planner.change({ site: { x: 5, y: 5 }, pos: { fuel: { x: 1, y: 1 } } });
  planner.setState({ title: 'Works' });
  expect(setup().draft).toBeNull();

  make(200);
  const fuel = () => listOf(planner).steps.find((s) => s.name === 'Fuel')!;
  expect(fuel()).toMatchObject({ isBuilt: false, what: '3 → 6 Refineries, 3 built' });
  fuel().toggle();
  setup().draft!.discard();
  expect(planner.state.built.fuel.machines[0].count).toBe(6);
  expect(planner.state).toMatchObject({ site: { x: 5, y: 5 }, title: 'Works' });
  expect(fuel().isBuilt).toBe(true);
});

test('a step that the draft no longer needs is listed', () => {
  planner.change({ bring: { ...FUEL.bring, compactedcoal: [] } });
  const { unused, steps } = listOf(planner);
  expect(unused.map((s) => [s.name, s.what])).toContainEqual(['Compacted Coal', '4 Assemblers']);
  expect(steps.map((s) => s.name)).not.toContain('Compacted Coal');
  expect(rowOf(setup().ins, 'Sulfur')).toMatchObject({ amount: '0', was: '80', open: null });
});

test('a quick plan has no draft, and becomes one with the draft in it when it leaves the map', () => {
  make(200);
  planner.library.takeOffMap('fuel', 'Fuel Works');
  expect(planner.state.kept).toBeNull();
  make(300);
  expect(setup().draft).toBeNull();
  planner.undo();
  planner.undo();
  expect(setup()).toMatchObject({ goals: [{ text: '200', was: '100' }] });

  planner.openPlan('oil');
  planner.openPage('plans');
  planner.library.takeOffMap('fuel', 'Fuel Works');
  expect(planById(planner, 'fuel')).toMatchObject({ isTrial: true, kept: null, goals: [goal('turbofuel', 200)] });
  planner.state.toast!.action!.run();
  expect(planById(planner, 'fuel')).toMatchObject({ isTrial: false, kept: { goals: [goal('turbofuel', 100)] } });
});

test('a quick plan is kept as it is when it is placed', () => {
  planner = open([{ ...FUEL, site: null }, OIL]);
  make(150);
  planner.map.place({ x: 0, y: 0 });
  expect(setup().draft).toBeNull();
  planner.map.settle();
  expect(setup().draft).toBeNull();
  make(200);
  expect(setup().goals[0].was).toBe('150');
});

test('nodes of a draft stay free for others, and those it gives up stay taken', () => {
  planner.change({ nodes: [1, 2] });
  planner.keepDraft();
  planner.change({ nodes: [2, 3] });
  planner.openPlan('oil');
  expect(Object.keys(planner.derive().owners)).toEqual(['1', '2']);
});

test('a quick plan that only a draft takes parts from is not deleted with the spare ones', () => {
  planner = open([
    FUEL,
    OIL,
    { id: 'coal', name: 'Coal', goals: [goal('compactedcoal', 80)] },
    { id: 'x', goals: [goal('wire', 1)] },
  ]);
  planner.supply.setSources('compactedcoal', [{ from: 'coal' }]);
  planner.openPage('plans');
  expect(planner.library.quickPlans()).toEqual({ spare: ['x'], kept: 1 });
});

test('a draft comes along in a backup, with its links', () => {
  make(200);
  planner.flush();
  const other = newPlanner({}, new MemoryStorage());
  other.library.add(planner.store.load().plans);
  const fuel = other.state.plans.find((p) => p.name === 'Fuel Works')!;
  const oil = other.state.plans.find((p) => p.name === 'Oil Field')!;
  expect(fuel.goals[0].text).toBe('200');
  expect(fuel.kept).toMatchObject({ goals: [goal('turbofuel', 100)], bring: { crudeoil: [{ from: oil.id }] } });
});
