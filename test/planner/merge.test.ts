import { describe, expect, test } from 'vitest';
import { toRate } from '../../src/core/format';
import { NODES } from '../../src/data/world';
import type { UncheckedPlan } from '../../src/plan/content';
import type { Planner } from '../../src/planner/Planner';
import { buildView } from '../../src/view';
import { editPlan, expectSaneView, goal, newPlanner, nodeOf, plannerWith } from '../helpers';

const AT = { site: { x: -700, y: -1400 } };
const NEAR = { site: { x: -500, y: -1400 } };
const FAR = { site: { x: 900, y: 0 } };
const MOTOR = { id: 'motor', name: 'Motor', goals: [goal('motor', 5)], bring: { stator: [{ from: 'stator' }] }, ...AT };
const STATOR = { id: 'stator', name: 'Stator', goals: [goal('stator', 30)], ...NEAR };

const named = (planner: Planner, name: string) => planner.network.factories().find((f) => f.name === name)!;
const goalsOf = (planner: Planner, name: string) =>
  Object.fromEntries(named(planner, name).plan.goals.map((g) => [g.id, toRate(g.text)]));
const stored = (planner: Planner) => structuredClone(planner.store.load().plans);
const open = (planner: Planner, name: string) => planner.openPlan(named(planner, name).id);
const pickOther = (planner: Planner, into: string, other: string) => {
  planner.library.askMerge(named(planner, other).id);
  buildView(planner)
    .merge!.choice!.rows.find((r) => r.name === into)!
    .pick();
  return buildView(planner).merge!.result!;
};
const merge = (planner: Planner, into: string, other: string) => pickOther(planner, into, other).run!();
/** With the first plan of them open, under the names they were given. */
const withPlans = (...plans: UncheckedPlan[]) => plannerWith(...plans);
const amounts = (rows: { name: string; amount: string }[]) => Object.fromEntries(rows.map((r) => [r.name, r.amount]));
const iron = NODES.filter((n) => n.item === 'ironore' && !n.well).map((n) => n.index);

describe('a supplier becomes part of the factory it supplies', () => {
  test('makes the part inside, and what is left stays a product', () => {
    const planner = withPlans(MOTOR, STATOR);
    const result = pickOther(planner, 'Motor', 'Stator');
    expect(buildView(planner).merge!.title).toBe('Stator becomes part of Motor');
    expect(amounts(result.outs)).toEqual({ Motor: '5', Stator: '20' });
    expect(amounts(result.ins)).toEqual({ 'Iron Ore': '247.5', Coal: '135', 'Copper Ore': '120' });
    expect(result.changes).toEqual([]);
    result.run!();
    expect(planner.state.dialog).toBeNull();
    expect(planner.state.plans).toHaveLength(1);
    expect(goalsOf(planner, 'Motor')).toEqual({ motor: 5, stator: 20 });
    expect(planner.state.bring).toEqual({});
    expect(nodeOf(planner, 'stator').rate).toBeCloseTo(30);
    expect(planner.state.site).toEqual(AT.site);
    expect(planner.isDraft).toBe(false);
    expect(planner.canUndo).toBe(true);
    expectSaneView(planner);
  });

  test('one that gives everything leaves no product', () => {
    const planner = withPlans(MOTOR, { ...STATOR, goals: [goal('stator', 10)] });
    merge(planner, 'Motor', 'Stator');
    expect(goalsOf(planner, 'Motor')).toEqual({ motor: 5 });
  });

  test('it works the other way round, under the other name', () => {
    const planner = withPlans(MOTOR, STATOR);
    open(planner, 'Stator');
    merge(planner, 'Stator', 'Motor');
    expect(goalsOf(planner, 'Stator')).toEqual({ stator: 20, motor: 5 });
    expect(planner.state.bring).toEqual({});
    expect(planner.state.site).toEqual(NEAR.site);
  });

  test('of a part that is short, the others still get their share', () => {
    const user = { ...MOTOR, id: 'user', name: 'User', ...FAR };
    const planner = withPlans(MOTOR, { ...STATOR, goals: [goal('stator', 10)] }, user);
    const shortOf = () => planner.network.supply('stator', named(planner, 'User').id)!.short;
    expect(shortOf()).toBeCloseTo(5);
    const result = pickOther(planner, 'Motor', 'Stator');
    expect(result.changes).toMatchObject([{ name: 'Stator', text: 'Makes the 5/min that were short' }]);
    result.run!();
    expect(shortOf()).toBeCloseTo(5);
    expect(goalsOf(planner, 'Motor')).toEqual({ motor: 5, stator: 5 });
  });

  test('two that supply each other end up with what they sell', () => {
    const planner = withPlans(
      { ...MOTOR, goals: [goal('motor', 5), goal('wire', 300)] },
      { ...STATOR, bring: { wire: [{ from: 'motor' }] } },
    );
    merge(planner, 'Motor', 'Stator');
    expect(goalsOf(planner, 'Motor')).toEqual({ motor: 5, wire: 60, stator: 20 });
    expect(nodeOf(planner, 'wire').rate).toBeCloseTo(300);
    expect(planner.state.bring).toEqual({});
  });

  test('what another supplier gives still comes in', () => {
    const planner = withPlans(
      { ...MOTOR, bring: { stator: [{ from: 'stator', rate: 6 }, { from: 'more' }] } },
      { ...STATOR, goals: [goal('stator', 6)] },
      { ...STATOR, id: 'more', name: 'More', goals: [goal('stator', 50)], ...FAR },
    );
    merge(planner, 'Motor', 'Stator');
    expect(planner.state.bring.stator).toEqual([{ from: named(planner, 'More').id }]);
    expect(planner.state.partly.stator).toBeCloseTo(4);
    expect(nodeOf(planner, 'stator').rate).toBeCloseTo(6);
  });

  test('a part that becomes a product says that it is no longer imported', () => {
    const planner = withPlans({ ...MOTOR, bring: { stator: [{ from: 'more' }] } }, STATOR, {
      ...STATOR,
      id: 'more',
      name: 'More',
      ...FAR,
    });
    const { changes } = pickOther(planner, 'Motor', 'Stator');
    expect(changes).toMatchObject([{ name: 'Stator', text: 'Made here, no longer imported' }]);
  });
});

describe('any two plans', () => {
  test('the same product adds up, with nodes and ticks', () => {
    const plate = { goals: [goal('ironplate', 20)] };
    const step = (count: number) => ({
      ironplate: { recipe: 'Iron Plate', machines: [{ machine: 'Constructor', count, shards: 0 }] },
    });
    const planner = withPlans(
      { id: 'a', name: 'A', ...plate, ...AT, nodes: [iron[0]], built: step(1) },
      { id: 'b', name: 'B', ...plate, goals: [goal('ironplate', 40)], ...FAR, nodes: [iron[1]], built: step(2) },
    );
    merge(planner, 'A', 'B');
    expect(goalsOf(planner, 'A')).toEqual({ ironplate: 60 });
    expect(planner.state.nodes).toEqual([iron[0], iron[1]]);
    expect(planner.state.built.ironplate.machines).toEqual([{ machine: 'Constructor', count: 3, shards: 0 }]);
  });

  test('imports of both are kept apart from what each makes itself', () => {
    const planner = withPlans(
      { id: 'a', name: 'A', goals: [goal('ironplate', 20)], bring: { ironingot: [{ from: 'i' }] }, ...AT },
      { id: 'b', name: 'B', goals: [goal('ironrod', 15)], ...NEAR },
      { id: 'i', name: 'I', goals: [goal('ironingot', 100)], ...FAR },
    );
    merge(planner, 'A', 'B');
    expect(planner.state.partly.ironingot).toBeCloseTo(30);
    expect(nodeOf(planner, 'ironingot')).toMatchObject({ brought: 30, rate: 15 });
  });

  test('two that import the same go on doing so, from the same suppliers', () => {
    const planner = withPlans(
      { id: 'a', name: 'A', goals: [goal('ironplate', 20)], bring: { ironingot: [{ from: 'i' }] }, ...AT },
      { id: 'b', name: 'B', goals: [goal('ironrod', 15)], bring: { ironingot: [{ from: 'j' }] }, ...NEAR },
      { id: 'i', name: 'I', goals: [goal('ironingot', 100)], ...FAR },
      { id: 'j', name: 'J', goals: [goal('ironingot', 15)], ...FAR },
    );
    merge(planner, 'A', 'B');
    expect(planner.state.partly).toEqual({});
    const { sources, short } = planner.network.flows().supply(planner.state.planId, 'ironingot');
    expect(sources.map((s) => s.rate)).toEqual([30, 15]);
    expect(short).toBe(0);
  });

  test('the recipe of the first one counts, and the rest keeps its own', () => {
    const planner = withPlans(
      { id: 'a', name: 'A', goals: [goal('wire', 30)], ...AT },
      {
        id: 'b',
        name: 'B',
        goals: [goal('wire', 30), goal('screws', 50)],
        preset: 'custom',
        rec: { wire: 'Iron Wire', screws: 'Cast Screws' },
        ...NEAR,
      },
    );
    const result = pickOther(planner, 'A', 'B');
    expect(result.changes).toMatchObject([{ name: 'Wire', text: 'Wire instead of Iron Wire' }]);
    result.run!();
    expect(planner.state.preset).toBe('custom');
    expect(Object.keys(planner.state.rec)).toEqual(['screws']);
  });

  test('a quick plan joins a factory, and a factory gives a quick plan its place', () => {
    const quick = { ...STATOR, site: null };
    const first = withPlans(MOTOR, quick);
    merge(first, 'Motor', 'Stator');
    expect(named(first, 'Motor').at).toEqual(AT.site);

    const second = withPlans(quick, MOTOR);
    merge(second, 'Stator', 'Motor');
    expect(named(second, 'Stator').at).toEqual(AT.site);
    expect(second.isDraft).toBe(false);
    second.undo();
    expect(named(second, 'Stator').at).toBeNull();
  });

  test('another kind of miner is said before', () => {
    const planner = withPlans({ ...MOTOR, miner: 1 }, { ...STATOR, miner: 3 });
    const { changes } = pickOther(planner, 'Motor', 'Stator');
    expect(changes).toMatchObject([{ name: 'Miners', text: 'Mk.1, 100% instead of Mk.3, 100%' }]);
  });

  test('more than a plan can make is refused', () => {
    const planner = withPlans(
      { ...STATOR, goals: [goal('stator', 90000)] },
      { ...STATOR, id: 'b', name: 'B', goals: [goal('stator', 90000)], ...FAR },
    );
    const { run, obstacle } = pickOther(planner, 'Stator', 'B');
    expect([run, obstacle]).toEqual([null, 'Would make more than 100,000/min of Stator']);
  });
});

describe('the other plans', () => {
  const USER = { id: 'user', name: 'User', goals: [goal('motor', 2)], bring: { stator: [{ from: 'stator' }] }, ...FAR };

  test('customers are supplied as before, and undo and redo bring everything back', () => {
    const planner = withPlans(MOTOR, STATOR, USER);
    const before = stored(planner);
    merge(planner, 'Motor', 'Stator');
    const after = stored(planner);
    const user = named(planner, 'User');
    expect(user.plan.bring.stator).toEqual([{ from: named(planner, 'Motor').id }]);
    expect(user.isDraft).toBe(false);
    expect(planner.network.supply('stator', user.id)!.short).toBe(0);
    planner.undo();
    expect(stored(planner)).toEqual(before);
    planner.redo();
    expect(stored(planner)).toEqual(after);
    planner.undo();
    expect(stored(planner)).toEqual(before);
  });

  test('undo keeps what was done to a customer since', () => {
    const planner = withPlans(MOTOR, STATOR, USER);
    merge(planner, 'Motor', 'Stator');
    const { id } = named(planner, 'User');
    editPlan(planner, id, (p) => {
      const goals = [goal('motor', 3)];
      return { ...p, goals, kept: { ...p.kept!, goals } };
    });
    planner.undo();
    expect(goalsOf(planner, 'User')).toEqual({ motor: 3 });
    expect(named(planner, 'User')).toMatchObject({ isDraft: false });
    expect(named(planner, 'User').plan.bring.stator).toEqual([{ from: named(planner, 'Stator').id }]);
  });

  test('a merge is not repeated once the other plan has changed', () => {
    const planner = withPlans(MOTOR, STATOR);
    merge(planner, 'Motor', 'Stator');
    planner.undo();
    editPlan(planner, named(planner, 'Stator').id, (p) => ({ ...p, name: 'Coils' }));
    planner.redo();
    expect(planner.state.plans).toHaveLength(2);
    expect(goalsOf(planner, 'Motor')).toEqual({ motor: 5 });
    expect(planner.canRedo).toBe(false);
  });
});

describe('from the list of plans', () => {
  test.each(['Motor', 'Stator', 'User'])('with %s behind it, the note takes it back', (behind) => {
    const user = { id: 'user', name: 'User', goals: [goal('motor', 2)], bring: { stator: [{ from: 'stator' }] } };
    const planner = withPlans(MOTOR, STATOR, user);
    open(planner, behind);
    planner.openPage('plans');
    const before = stored(planner);
    merge(planner, 'Motor', 'Stator');
    expect(planner.state.page).toBe('plans');
    expect(named(planner, 'Motor').products).toEqual(['motor', 'stator']);
    expect(named(planner, 'User').plan.bring.stator).toEqual([{ from: named(planner, 'Motor').id }]);
    planner.flush();
    expect(planner.state.plans).toHaveLength(2);
    const { deleted } = buildView(planner).plans!;
    expect(deleted!.label).toBe('Merged Stator into Motor.');
    deleted!.undo();
    planner.flush();
    expect(stored(planner)).toEqual(before);
    expect(named(planner, 'User').plan.bring.stator).toEqual([{ from: named(planner, 'Stator').id }]);
    expect(buildView(planner).plans!.deleted).toBeNull();
  });

  test('linked plans come first, then factories, then quick plans', () => {
    const planner = withPlans(
      MOTOR,
      { id: 'q', name: 'Idea', goals: [goal('wire', 30)] },
      { id: 'c', name: 'Cable', goals: [goal('cable', 30)], ...FAR },
      STATOR,
    );
    planner.library.askMerge(named(planner, 'Motor').id);
    const { rows, search } = buildView(planner).merge!.choice!;
    expect(rows.map((r) => [r.name, r.about])).toEqual([
      ['Stator', 'Supplies Motor'],
      ['Cable', ''],
      ['Idea', 'Quick plan'],
    ]);
    expect(search).toBeNull();
  });

  test('a plan that is alone has nothing to merge with', () => {
    const planner = withPlans({ ...MOTOR, bring: {} });
    planner.openPage('plans');
    const names = buildView(planner).plans!.factories[0].more.map((m) => m.name);
    expect(names).not.toContain('Merge into…');
    expect(newPlanner().state.merging).toBeNull();
  });
});

test.each(['list', 'map'] as const)('from its own %s, the other plan comes on screen with the way back', (tab) => {
  const planner = withPlans(MOTOR, STATOR);
  const before = stored(planner);
  open(planner, 'Stator');
  planner.showTab(tab);
  merge(planner, 'Motor', 'Stator');
  expect(planner.planName).toBe('Motor');
  expect(planner.tab).toBe(tab);
  expect(goalsOf(planner, 'Motor')).toEqual({ motor: 5, stator: 20 });
  planner.undo();
  expect(planner.planName).toBe('Motor');
  expect(stored(planner)).toEqual(before);
});

test('a draft that becomes part of another plan is a draft there', () => {
  const planner = withPlans(STATOR, MOTOR);
  planner.setAmount(0, 50);
  const result = pickOther(planner, 'Motor', 'Stator');
  expect(amounts(result.outs)).toEqual({ Motor: '5', Stator: '40' });
  result.run!();
  expect(goalsOf(planner, 'Motor')).toEqual({ motor: 5, stator: 40 });
  expect(planner.isDraft).toBe(true);
  planner.discardDraft();
  expect(goalsOf(planner, 'Motor')).toEqual({ motor: 5, stator: 20 });
});

test('changes that are not kept yet stay a draft', () => {
  const planner = withPlans(MOTOR, STATOR);
  planner.setAmount(0, 10);
  expect(planner.isDraft).toBe(true);
  merge(planner, 'Motor', 'Stator');
  expect(goalsOf(planner, 'Motor')).toEqual({ motor: 10, stator: 10 });
  expect(planner.isDraft).toBe(true);
  planner.discardDraft();
  expect(goalsOf(planner, 'Motor')).toEqual({ motor: 5, stator: 20 });
});
