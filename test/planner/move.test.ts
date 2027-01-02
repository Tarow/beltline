import { describe, expect, test } from 'vitest';
import { NODES } from '../../src/data/world';
import { toRate } from '../../src/core/format';
import { nodeOutput } from '../../src/map/siting';
import { distance } from '../../src/map/terrain';
import { unpackPlan, type SavedPlan, type UncheckedPlan } from '../../src/plan/content';
import type { Planner } from '../../src/planner/Planner';
import { buildView } from '../../src/view';
import {
  alertTexts,
  deletePlan,
  detailsOf,
  editPlan,
  expectSaneView,
  goal,
  nodeOf,
  planById,
  plannerWith,
} from '../helpers';

const AT = { site: { x: -700, y: -1400 } };
const NEAR = { site: { x: -500, y: -1400 } };
const FAR = { site: { x: 900, y: 0 } };
const MOTORS = { id: 'motors', name: 'Motors', goals: [goal('motor', 10)], ...AT };

const openMove = (planner: Planner, item: string) => {
  detailsOf(planner, item).move!();
  const { move } = buildView(planner);
  return move!;
};
const moveTo = (planner: Planner, item: string, name?: string) => {
  const { start, rows } = openMove(planner, item);
  if (name) rows.find((r) => r.name === name)!.pick!();
  else start.pick();
};
const named = (planner: Planner, name: string) => planner.network.factories().find((f) => f.name === name)!;
const goalsOf = (planner: Planner, name: string) => named(planner, name).plan.goals.map((g) => [g.id, toRate(g.text)]);
/** What all plans make of everything together, each part that one gives to another counted once. */
const madeOf = (planner: Planner, item: string) =>
  planner.network
    .factories()
    .filter((f) => !f.plan.bring[item] || f.plan.partly[item])
    .reduce((sum, f) => sum + (planner.network.solve(f).nodes[item]?.rate ?? 0), 0);
const shortages = (planner: Planner) =>
  planner.network.factories().flatMap((f) =>
    Object.keys(f.plan.bring).flatMap((id) => {
      const { sources, short } = planner.network.flows().supply(f.id, id);
      return sources.length && short ? [`${f.name}: ${id} ${short}`] : [];
    }),
  );
const stored = (planner: Planner) => planner.store.load().plans.map((p) => ({ ...p }));

describe('moving a part to a new factory', () => {
  test('makes it there with its own ingredients, next to the old one and linked', () => {
    const planner = plannerWith(MOTORS);
    const rods = nodeOf(planner, 'ironrod').rate;
    moveTo(planner, 'rotor');
    expect(planner.state.dialog).toBeNull();
    const rotor = named(planner, 'Rotor');
    expect(goalsOf(planner, 'Rotor')).toEqual([['rotor', 20]]);
    expect(planner.state.bring.rotor).toEqual([{ from: rotor.id }]);
    expect(distance(rotor.at!, AT.site)).toBeLessThan(200);
    expect(madeOf(planner, 'ironrod')).toBeCloseTo(rods);
    expect(madeOf(planner, 'rotor')).toBeCloseTo(20);
    expect(shortages(planner)).toEqual([]);
    expect(planner.isDraft).toBe(false);
    expect(named(planner, 'Rotor').isDraft).toBe(false);
    expect(alertTexts(planner)).toEqual([]);
    expectSaneView(planner);
  });

  test('a second part can join it, and undo takes one back after the other', () => {
    const planner = plannerWith(MOTORS);
    const first = stored(planner);
    moveTo(planner, 'rotor');
    const second = stored(planner);
    moveTo(planner, 'stator', 'Rotor');
    const third = stored(planner);
    expect(planner.state.plans).toHaveLength(2);
    expect(goalsOf(planner, 'Rotor and Stator')).toEqual([
      ['rotor', 20],
      ['stator', 20],
    ]);
    expect(Object.keys(planner.derive().solution.nodes).sort()).toEqual(['motor', 'rotor', 'stator']);
    expect(shortages(planner)).toEqual([]);
    planner.undo();
    expect(stored(planner)).toEqual(second);
    planner.undo();
    expect(stored(planner)).toEqual(first);
    planner.redo();
    planner.redo();
    expect(stored(planner)).toEqual(third);
  });

  test('a product takes its customers along', () => {
    const planner = plannerWith(
      { ...MOTORS, goals: [goal('motor', 10), goal('rotor', 5)] },
      { id: 'user', name: 'User', goals: [goal('motor', 1)], bring: { rotor: [{ from: 'motors' }] }, ...FAR },
      { id: 'quick', name: 'Idea', goals: [goal('motor', 1)], bring: { rotor: [{ from: 'motors' }] } },
    );
    const before = stored(planner);
    moveTo(planner, 'rotor');
    expect(goalsOf(planner, 'Motors')).toEqual([['motor', 10]]);
    expect(goalsOf(planner, 'Rotor')).toEqual([['rotor', 25]]);
    const { id } = named(planner, 'Rotor');
    ['User', 'Idea'].forEach((name) => expect(named(planner, name).plan.bring.rotor).toEqual([{ from: id }]));
    expect(named(planner, 'User').isDraft).toBe(false);
    planner.undo();
    expect(stored(planner)).toEqual(before);
  });

  test('recipes, speeds and suppliers go along, and only the ticks of steps that are gone', () => {
    const machines = [{ machine: 'Constructor', count: 3, shards: 0 }];
    const planner = plannerWith(
      {
        ...MOTORS,
        // The frames go on needing rods.
        goals: [goal('motor', 10), goal('modularframe', 1)],
        preset: 'custom',
        rec: { screws: 'Cast Screws', wire: 'Iron Wire' },
        pace: { rotor: 0.5 },
        bring: { ironingot: [{ from: 'ingots' }] },
        built: { rotor: { recipe: 'Rotor', machines }, ironrod: { recipe: 'Iron Rod', machines } },
      },
      { id: 'ingots', name: 'Ingots', goals: [goal('ironingot', 1000)], ...FAR },
    );
    const ingots = named(planner, 'Ingots').id;
    moveTo(planner, 'rotor');
    const { plan } = named(planner, 'Rotor');
    expect(plan).toMatchObject({ preset: 'custom', pace: { rotor: 0.5 }, bring: { ironingot: [{ from: ingots }] } });
    expect(Object.keys(plan.rec)).toEqual(['screws']);
    expect(Object.keys(plan.built)).toEqual(['rotor']);
    expect(Object.keys(planner.state.built)).toEqual(['ironrod']);
    expect(planner.state.pace).toEqual({});
    expect(shortages(planner)).toEqual([]);
  });

  test('a part that is imported in part is shared out', () => {
    const planner = plannerWith(
      { ...MOTORS, bring: { ironrod: [{ from: 'rods' }] }, partly: { ironrod: 60 } },
      { id: 'rods', name: 'Rods', goals: [goal('ironrod', 60)], ...FAR },
    );
    const made = nodeOf(planner, 'ironrod').rate;
    moveTo(planner, 'rotor');
    const rotor = named(planner, 'Rotor');
    const share = (rotor.plan.partly.ironrod ?? 0) + (planner.state.partly.ironrod ?? 0);
    expect(share).toBeCloseTo(60);
    expect(planner.network.solve(rotor).nodes.ironrod.rate + (nodeOf(planner, 'ironrod')?.rate ?? 0)).toBeCloseTo(made);
    expect(shortages(planner)).toEqual([]);
  });

  test('so is an ingredient of such a part', () => {
    const bring = { stator: [], wire: [] };
    const planner = plannerWith({
      ...MOTORS,
      goals: [goal('motor', 10), goal('cable', 20)],
      bring,
      partly: { stator: 15, wire: 10 },
    });
    const made = (item: string) => madeOf(planner, item);
    const before = ['stator', 'wire', 'copperore'].map(made);
    moveTo(planner, 'motor');
    const { plan } = named(planner, 'Motor');
    expect(plan.partly.stator).toBeCloseTo(15);
    expect(plan.partly.wire + planner.state.partly.wire).toBeCloseTo(10);
    ['stator', 'wire', 'copperore'].forEach((item, i) => expect(made(item), item).toBeCloseTo(before[i]));
  });

  test('only nodes that can be spared go along', () => {
    const iron = NODES.filter((n) => n.item === 'ironore' && !n.well)
      .sort((a, b) => distance(a, AT.site) - distance(b, AT.site))
      .slice(0, 4)
      .map((n) => n.index);
    const copper = NODES.find((n) => n.item === 'copperore')!.index;
    const planner = plannerWith({ ...MOTORS, nodes: [...iron, copper] });
    moveTo(planner, 'rotor');
    const { nodes } = named(planner, 'Rotor');
    expect(nodes.length).toBeGreaterThan(0);
    expect([...nodes, ...planner.state.nodes].sort()).toEqual([...iron, copper].sort());
    expect(nodes).not.toContain(copper);
    const need = nodeOf(planner, 'ironore')?.rate ?? 0;
    const has = planner.state.nodes
      .filter((i) => NODES[i].item === 'ironore')
      .reduce((sum, i) => sum + nodeOutput(NODES[i], planner.state.miner), 0);
    expect(has).toBeGreaterThanOrEqual(need);
  });

  test('ore can go too, with its nodes', () => {
    const iron = NODES.filter((n) => n.item === 'ironore' && !n.well)
      .slice(0, 2)
      .map((n) => n.index);
    const planner = plannerWith({ id: 'a', name: 'Plates', goals: [goal('ironplate', 20)], nodes: iron, ...AT });
    moveTo(planner, 'ironore');
    expect(goalsOf(planner, 'Iron Ore')).toEqual([['ironore', 30]]);
    expect(named(planner, 'Iron Ore').nodes.length).toBeGreaterThan(0);
    expect(planner.derive().nodeUse.needs).toEqual([]);
  });

  test('a by-product stays where it is made', () => {
    const planner = plannerWith({ id: 'a', name: 'Oil', goals: [goal('plastic', 20), goal('fuel', 100)], ...AT });
    const own = nodeOf(planner, 'heavyoilresidue');
    expect(own.from.length).toBeGreaterThan(0);
    moveTo(planner, 'fuel');
    expect(goalsOf(planner, 'Oil')).toEqual([['plastic', 20]]);
    expect(goalsOf(planner, 'Fuel')).toEqual([['fuel', 100]]);
  });

  test('a quick plan gets another quick plan, and no factory is offered', () => {
    const planner = plannerWith({ id: 'q', name: 'Idea', goals: [goal('motor', 10)] }, { ...MOTORS });
    const { start, rows } = openMove(planner, 'rotor');
    expect([start.name, rows]).toEqual(['New plan', []]);
    start.pick();
    expect(named(planner, 'Rotor').at).toBeNull();
  });
});

describe('moving a part to a factory that is there', () => {
  test('lists them by distance, with what they make and what is different', () => {
    const planner = plannerWith(
      MOTORS,
      { id: 'f', name: 'Far', goals: [goal('cable', 1)], ...FAR },
      { id: 'n', name: 'Near', goals: [goal('rotor', 7)], preset: 'custom', rec: { rotor: 'Steel Rotor' }, ...NEAR },
      { id: 'i', name: 'Idea', goals: [goal('rotor', 7)] },
    );
    const { title, rows } = openMove(planner, 'rotor');
    expect(title).toBe('Move Rotor, 20/min');
    expect(rows.map((r) => [r.name, r.note])).toEqual([
      ['Near', 'Uses Steel Rotor, not Rotor'],
      ['Far', ''],
    ]);
    expect(rows[0].about).toBe('200 m, makes 7/min');
    rows[0].pick!();
    expect(goalsOf(planner, 'Near')).toEqual([['rotor', 27]]);
    expect(named(planner, 'Near').plan.rec.rotor!.name).toBe('Steel Rotor');
  });

  test('one that took the part from here makes it for itself, and nobody is short', () => {
    const planner = plannerWith(
      { ...MOTORS, goals: [goal('motor', 10), goal('rotor', 4)] },
      { id: 'u', name: 'User', goals: [goal('motor', 2)], bring: { rotor: [{ from: 'motors' }] }, ...NEAR },
    );
    const before = madeOf(planner, 'rotor');
    moveTo(planner, 'rotor', 'User');
    expect(goalsOf(planner, 'User')).toEqual([
      ['motor', 2],
      ['rotor', 20],
    ]);
    expect(named(planner, 'User').plan.bring).toEqual({});
    expect(madeOf(planner, 'rotor')).toBeCloseTo(before);
    expect(shortages(planner)).toEqual([]);
  });

  test('one that gave an ingredient to this one uses it itself', () => {
    const planner = plannerWith(
      { ...MOTORS, bring: { ironrod: [{ from: 'rods' }] } },
      { id: 'rods', name: 'Rods', goals: [goal('ironrod', 500)], ...NEAR },
    );
    const needed = nodeOf(planner, 'ironrod').rate;
    planner.openPlan(named(planner, 'Rods').id);
    planner.change({ goals: [goal('ironrod', needed)] });
    planner.keepDraft();
    planner.openPlan(named(planner, 'Motors').id);
    const made = madeOf(planner, 'ironrod');
    moveTo(planner, 'rotor', 'Rods');
    expect(madeOf(planner, 'ironrod')).toBeCloseTo(made, 1);
    expect(shortages(planner)).toEqual([]);
  });

  test('also if it was only one of those that gave it', () => {
    const planner = plannerWith(
      { ...MOTORS, bring: { ironrod: [{ from: 'rods', rate: 60 }, { from: 'more' }] } },
      { id: 'rods', name: 'Rods', goals: [goal('ironrod', 60), goal('screws', 10)], ...NEAR },
      { id: 'more', name: 'More', goals: [goal('ironrod', 500)], ...FAR },
    );
    const before = planner.network.solve(named(planner, 'Rods')).nodes.ironrod.rate;
    moveTo(planner, 'rotor', 'Rods');
    const { ironrod } = planner.network.solve(named(planner, 'Rods')).nodes;
    expect(ironrod.rate, 'as much as before').toBeCloseTo(before);
    expect(ironrod.brought).toBeGreaterThan(0);
    expect(goalsOf(planner, 'Rods')).toEqual([
      ['screws', 10],
      ['rotor', 20],
    ]);
    expect(shortages(planner)).toEqual([]);
  });

  test('one that imports an ingredient goes on with that, and makes the rest', () => {
    const planner = plannerWith(
      MOTORS,
      { id: 'u', name: 'User', goals: [goal('modularframe', 1)], bring: { ironrod: [{ from: 'rods' }] }, ...NEAR },
      { id: 'rods', name: 'Rods', goals: [goal('ironrod', 50)], ...FAR },
    );
    const user = () => planner.network.solve(named(planner, 'User')).nodes.ironrod;
    const taken = user().brought;
    moveTo(planner, 'rotor', 'User');
    expect(user().brought).toBeCloseTo(taken);
    expect(user().rate).toBeGreaterThan(0);
    expect(shortages(planner)).toEqual([]);
  });

  test('what was imported for it still is, also where the other makes some itself', () => {
    const planner = plannerWith(
      { ...MOTORS, bring: { ironrod: [{ from: 'rods' }] } },
      { id: 'n', name: 'Near', goals: [goal('modularframe', 1)], ...NEAR },
      { id: 'rods', name: 'Rods', goals: [goal('ironrod', 500)], ...FAR },
    );
    const near = () => planner.network.solve(named(planner, 'Near')).nodes.ironrod;
    const [made, imported] = [near().rate, nodeOf(planner, 'ironrod').brought];
    moveTo(planner, 'rotor', 'Near');
    expect(near().rate).toBeCloseTo(made);
    expect(near().brought).toBeCloseTo(imported);
    expect(named(planner, 'Near').plan.bring.ironrod).toEqual([{ from: named(planner, 'Rods').id }]);
  });

  test('recipes that are off there stay off', () => {
    const near = { id: 'n', name: 'Near', goals: [goal('cable', 5)], preset: 'standard', rec: { wire: 'Iron Wire' } };
    const planner = plannerWith({ ...MOTORS, preset: 'custom', rec: { screws: 'Cast Screws' } }, { ...near, ...NEAR });
    moveTo(planner, 'rotor', 'Near');
    expect(Object.keys(named(planner, 'Near').plan.rec)).toEqual(['screws']);
  });

  test('is off where it would come to more than a product can have', () => {
    const planner = plannerWith(
      { ...MOTORS, goals: [goal('motor', 10), goal('rotor', 60_000)] },
      { id: 'n', name: 'Near', goals: [goal('rotor', 60_000)], ...NEAR },
    );
    expect(openMove(planner, 'rotor').rows[0]).toMatchObject({ note: 'Would make more than 100,000/min', pick: null });
  });

  test('does nothing once it is the only product left', () => {
    const planner = plannerWith({ ...MOTORS, goals: [goal('motor', 10), goal('rotor', 5)] });
    const { start } = openMove(planner, 'rotor');
    planner.change({ goals: [goal('rotor', 5)] });
    planner.keepDraft();
    start.pick();
    expect(planner.state.plans).toHaveLength(1);
    expect(planner.state.goals).toEqual([goal('rotor', 5)]);
    expect(planner.state.dialog).toBeNull();
  });

  test('moving a part out and back again leaves one factory that makes it', () => {
    const planner = plannerWith({ ...MOTORS, goals: [goal('motor', 10), goal('rotor', 5)] });
    const before = madeOf(planner, 'ironrod');
    moveTo(planner, 'rotor');
    moveTo(planner, 'stator', 'Rotor');
    planner.openPlan(planner.state.plans[1].id);
    moveTo(planner, 'rotor', 'Motors');
    expect(planner.network.factories().filter((f) => f.plan.goals.some((g) => g.id === 'rotor'))).toHaveLength(1);
    expect(madeOf(planner, 'ironrod')).toBeCloseTo(before);
    expect(shortages(planner)).toEqual([]);
  });

  test('is off while the other has a draft or buys the part elsewhere, and while this one has a draft', () => {
    const planner = plannerWith(
      MOTORS,
      { id: 'd', name: 'Draft', goals: [goal('cable', 1)], ...NEAR },
      { id: 'b', name: 'Buyer', goals: [goal('motor', 1)], bring: { rotor: [{ from: 'x' }] }, ...FAR },
      { id: 'x', name: 'Rotors', goals: [goal('rotor', 50)], ...FAR },
    );
    planner.openPlan(named(planner, 'Draft').id);
    planner.setAmount(0, 9);
    planner.openPlan(named(planner, 'Motors').id);
    const { rows } = openMove(planner, 'rotor');
    const row = (name: string) => rows.find((r) => r.name === name)!;
    expect(row('Draft')).toMatchObject({ note: 'Has changes that are not kept yet', pick: null });
    expect(row('Buyer')).toMatchObject({ note: 'Imports Rotor already', pick: null });
    planner.close();
    planner.setAmount(0, 11);
    expect(openMove(planner, 'rotor').isDraft).toBe(true);
  });
});

test('can’t be done with the only product, power, or what is imported', () => {
  const planner = plannerWith({ ...MOTORS, goals: [goal('motor', 10), goal('power', 100)], bring: { rotor: [] } });
  expect(detailsOf(planner, 'motor').move).not.toBeNull();
  expect(detailsOf(planner, 'power').move).toBeNull();
  expect(detailsOf(planner, 'rotor').move).toBeNull();
  planner.change({ goals: [goal('motor', 10)] });
  expect(detailsOf(planner, 'motor').move).toBeNull();
});

describe('undoing a move', () => {
  const moved = () => {
    const planner = plannerWith(MOTORS, { id: 'n', name: 'Near', goals: [goal('cable', 5)], ...NEAR });
    moveTo(planner, 'rotor', 'Near');
    return { planner, id: named(planner, 'Near').id };
  };
  test('keeps what someone else did to the other factory since, and makes no draft of it', () => {
    const { planner, id } = moved();
    const edit = (p: SavedPlan): SavedPlan => ({ ...p, name: 'Nearby', miner: 3, kept: { ...p.kept!, miner: 3 } });
    editPlan(planner, id, edit);
    planner.undo();
    expect(planById(planner, id)).toMatchObject({ name: 'Nearby', miner: 3, goals: [goal('cable', 5)] });
    expect(named(planner, 'Nearby').isDraft).toBe(false);
    expect(planner.state.bring).toEqual({});
  });
  test('does not bring back one that was deleted since', () => {
    const { planner, id } = moved();
    deletePlan(planner, id);
    planner.undo();
    expect(planner.state.plans).toHaveLength(1);
    expect(planner.state.bring).toEqual({});
  });
  test('leaves a new factory that someone worked on', () => {
    const planner = plannerWith(MOTORS);
    moveTo(planner, 'rotor');
    editPlan(planner, named(planner, 'Rotor').id, (p) => ({ ...p, name: 'Mine' }));
    planner.undo();
    expect(planner.state.plans).toHaveLength(2);
    expect(planner.state.bring).toEqual({});
  });
});

describe('undoing a move of nodes', () => {
  const iron = NODES.filter((n) => n.item === 'ironore' && !n.well)
    .sort((a, b) => distance(a, AT.site) - distance(b, AT.site))
    .slice(0, 4)
    .map((n) => n.index);
  const claimed = (planner: Planner) => stored(planner).flatMap((p) => p.nodes);

  test('gives each to one factory, also if the new one stays', () => {
    const planner = plannerWith({ ...MOTORS, nodes: iron });
    moveTo(planner, 'rotor');
    const { id, nodes } = named(planner, 'Rotor');
    expect(nodes.length).toBeGreaterThan(0);
    editPlan(planner, id, (p) => ({ ...p, name: 'Mine' }));
    planner.undo();
    expect(claimed(planner).sort()).toEqual([...iron].sort());
    expect(named(planner, 'Mine').isDraft).toBe(false);
    planner.redo();
    expect(claimed(planner).sort()).toEqual([...iron].sort());
    expect(named(planner, 'Mine').nodes).toEqual(nodes);
  });

  test('leaves one that makes nothing else by now with what it got', () => {
    const planner = plannerWith(
      { ...MOTORS, nodes: iron },
      { id: 'n', name: 'Near', goals: [goal('cable', 5)], ...NEAR },
    );
    moveTo(planner, 'rotor', 'Near');
    const goals = [goal('rotor', 20)];
    editPlan(planner, named(planner, 'Near').id, (p) => ({ ...p, goals, kept: { ...p.kept!, goals } }));
    planner.undo();
    expect(goalsOf(planner, 'Near')).toEqual([['rotor', 20]]);
    expect(claimed(planner).sort()).toEqual([...iron].sort());
  });
});

test('a new factory at the edge of the map stands beside the old one', () => {
  const planner = plannerWith({ ...MOTORS, site: { x: 4253, y: 0 } });
  moveTo(planner, 'rotor');
  expect(distance(named(planner, 'Rotor').at!, planner.state.site!)).toBeGreaterThanOrEqual(70);
});

test('every part of a large plan can go to a new factory and to one that is there, without a shortage', () => {
  const big: UncheckedPlan = {
    id: 'big',
    name: 'Big',
    goals: [goal('heavymodularframe', 4), goal('motor', 10)],
    ...AT,
  };
  const other: UncheckedPlan = {
    id: 'o',
    name: 'Other',
    goals: [goal('reinforcedironplate', 5), goal('stator', 3)],
    ...NEAR,
  };
  const items = Object.keys(plannerWith(big).derive().solution.nodes);
  let count = 0;
  items.forEach((item) =>
    [undefined, 'Other'].forEach((to) => {
      const planner = plannerWith(big, other);
      if (!detailsOf(planner, item).move) return;
      const before = stored(planner);
      const ore = () => planner.network.factories().reduce((sum, f) => sum + planner.network.solve(f).ore, 0);
      const total = ore();
      moveTo(planner, item, to);
      count++;
      expect(shortages(planner), item).toEqual([]);
      expect(Math.abs(ore() - total), item).toBeLessThan(0.5);
      planner.state.plans.forEach((p) => expect(unpackPlan(p).goals.length, item).toBeGreaterThan(0));
      planner.undo();
      expect(stored(planner), item).toEqual(before);
    }),
  );
  expect(count).toBeGreaterThan(20);
});
