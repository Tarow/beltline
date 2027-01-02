import { describe, expect, test } from 'vitest';
import type { Planner } from '../../src/planner/Planner';
import { buildView } from '../../src/view';
import { progressText } from '../../src/view/progress';
import { goal, listOf as buildListOf, MemoryStorage, newPlanner, plannerWith } from '../helpers';

const listOf = (planner: Planner) => buildView(planner).plans!;
const choicesOf = (planner: Planner, name: string) => {
  const { factories, quick } = listOf(planner);
  return [...factories, ...quick].find((row) => row.name === name)!.more;
};
const choose = (planner: Planner, name: string, action: string) =>
  choicesOf(planner, name)
    .find((c) => c.name === action)!
    .run();
const names = (planner: Planner) => ({
  factories: listOf(planner).factories.map((row) => row.name),
  quick: listOf(planner).quick.map((row) => row.name),
});
const wire = (name: string, patch: object = {}) => ({ id: name, name, goals: [goal('wire', 30)], ...patch });
const placed = { site: { x: 0, y: 0 } };
const from = (...suppliers: string[]) => ({ bring: { copperingot: suppliers.map((id) => ({ from: id })) } });

describe('the overview', () => {
  test('has factories by name, and then quick plans with the newest first', () => {
    const planner = plannerWith(wire('B', placed), wire('Old'), wire('A 10', placed), wire('New'), wire('A 9', placed));
    planner.openPage('plans');
    expect(names(planner)).toEqual({ factories: ['A 9', 'A 10', 'B'], quick: ['New', 'Old'] });
  });

  test('shows five quick plans until more are asked for, and always the one being renamed', () => {
    const planner = plannerWith(...Array.from({ length: 7 }, (_, i) => wire(`Plan ${i}`)));
    planner.openPage('plans');
    expect(listOf(planner).quick).toHaveLength(5);
    const { id } = planner.state.plans[0];
    planner.library.startRenaming(id, 'Plan 0');
    expect(names(planner).quick).toContain('Plan 0');
    planner.library.stopRenaming();
    listOf(planner).showAll!();
    expect(listOf(planner).quick).toHaveLength(7);
    expect(listOf(planner).showAll).toBeNull();
  });

  test('can be searched by name and part once there are many plans', () => {
    const planner = plannerWith(wire('First', placed), wire('Second'));
    planner.openPage('plans');
    expect(listOf(planner).filter).toBeNull();
    planner.library.add(Array.from({ length: 6 }, (_, i) => ({ name: `Motors ${i}`, goals: [goal('motor', 5 + i)] })));
    const search = (text: string) => {
      listOf(planner).filter!.type(text);
      return names(planner);
    };
    expect(search(' wire')).toEqual({ factories: ['First'], quick: ['Second'] });
    expect(search('MOTORS').quick, 'all of them').toHaveLength(6);
    expect(search('second').quick).toEqual(['Second']);
    expect(search('copper ore'), 'what goes in counts too').toMatchObject({ factories: ['First'] });
    expect(search('nonsense')).toEqual({ factories: [], quick: [] });
    expect(listOf(planner).filter!.result!.text).toBe('Nothing found');
  });

  test('can be filtered by several inputs and outputs, but not by what stays inside a factory', () => {
    const make = (name: string, ...items: string[]) =>
      wire(name, { ...placed, goals: items.map((id) => goal(id, 10)) });
    const planner = plannerWith(
      make('Wire', 'wire'),
      make('Cable', 'cable'),
      make('Rods', 'ironrod'),
      make('Both', 'wire', 'ironrod'),
      ...Array.from({ length: 4 }, (_, i) => make(`Concrete ${i}`, 'concrete')),
    );
    planner.openPage('plans');
    const menu = (name: string) => listOf(planner).filter!.menus.find((m) => m.name === name)!;
    const toggle = (name: string, part: string) =>
      menu(name)
        .list()
        .find((p) => p.name === part)!
        .toggle();
    expect(
      menu('Outputs')
        .list()
        .map((p) => p.name),
    ).toEqual(['Cable', 'Concrete', 'Iron Rod', 'Wire']);
    expect(
      menu('Inputs')
        .list()
        .map((p) => p.name),
      'no wire, which the cables only need on the way',
    ).toEqual(['Copper Ore', 'Iron Ore', 'Limestone']);

    toggle('Outputs', 'Wire');
    expect(names(planner).factories, 'not the cables').toEqual(['Both', 'Wire']);
    toggle('Outputs', 'Iron Rod');
    expect(menu('Outputs').value).toBe('Wire +1');
    expect(names(planner).factories, 'any of them is enough').toEqual(['Both', 'Rods', 'Wire']);
    toggle('Inputs', 'Iron Ore');
    expect(names(planner).factories, 'both menus have to match').toEqual(['Both', 'Rods']);
    expect(listOf(planner).filter!.result!.text).toBe('2 found');
    toggle('Outputs', 'Wire');
    expect(menu('Outputs').value).toBe('Iron Rod');

    listOf(planner).filter!.result!.clear();
    expect(names(planner).factories).toHaveLength(8);
    expect(listOf(planner).filter!.result).toBeNull();
  });

  test('keeps its filter from page to page, but never hides what was just added', () => {
    const planner = plannerWith(...Array.from({ length: 8 }, (_, i) => wire(`Wire ${i}`, placed)));
    planner.openPage('plans');
    listOf(planner).filter!.type('wire 3');
    planner.openPage('map');
    expect(buildView(planner).map!.panel.overview!.found).toHaveLength(1);
    void planner.openPlan(planner.state.plans[3].id);
    planner.leavePlan();
    planner.openPage('plans');
    expect(names(planner).factories).toEqual(['Wire 3']);
    planner.library.add([{ name: 'Motors', goals: [goal('motor', 5)] }]);
    expect(names(planner)).toMatchObject({ quick: ['Motors'] });
    expect(names(planner).factories).toHaveLength(8);
  });

  test('knows of a factory how much of it is built', () => {
    const planner = plannerWith(wire('Rods', { goals: [goal('ironrod', 60)], ...placed }));
    const { id } = planner.state.plans[0];
    const status = () => progressText(planner, id);
    planner.openPage('plans');
    expect(status(), 'nothing was ticked').toBe('');

    planner.openPlan(id);
    buildListOf(planner).buildAll!();
    expect(buildListOf(planner)).toMatchObject({ doneText: '3 of 3 steps built', buildAll: null });
    planner.openPage('plans');
    expect(status()).toBe('Built');

    planner.openPlan(id);
    planner.change({ goals: [goal('ironrod', 600)] });
    planner.openPage('plans');
    expect(status(), 'a draft counts for nothing yet').toBe('Built');
    planner.openPlan(id);
    planner.keepDraft();
    planner.openPage('plans');
    expect(status()).toBe('0 of 3 steps built');
    [1, 2].forEach(() => planner.undo());
    expect(status()).toBe('Built');
    planner.undo();
    expect(status(), 'ticking all of it is one step').toBe('');
  });

  test('names a quick plan after what it makes, and the factories it is for', () => {
    const planner = plannerWith(
      { id: 'q', goals: [goal('copperingot', 30)] },
      wire('Works', { ...placed, ...from('q') }),
      wire('Idea', from('q')),
    );
    planner.openPage('plans');
    expect(listOf(planner).quick).toMatchObject([
      { title: 'Idea', products: '30 Wire', purpose: '' },
      { title: '30 Copper Ingot', products: '', purpose: 'for Works' },
    ]);
  });
});

describe('converting', () => {
  test('a quick plan goes to its own map from the list', () => {
    const planner = plannerWith(wire('A'));
    planner.openPage('plans');
    listOf(planner).quick[0].tryOnMap();
    expect(planner.route).toMatchObject({ at: 'plan', tab: 'map' });
    planner.map.place({ x: 0, y: 0 });
    expect(planner.state.isTrial).toBe(true);
    planner.map.settle();
    expect(planner.state.isTrial).toBe(false);
  });

  test.each(['open', 'closed'])('a factory that is %s can be taken off the map, and undo puts it back', (which) => {
    const built = { wire: { recipe: 'Wire', machines: [{ machine: 'Constructor', count: 1, shards: 0 }] } };
    const links = { bring: { copperingot: [] } };
    const planner = plannerWith(wire('Other'), wire('Works', { ...placed, nodes: [209], built, ...links }));
    if (which === 'open') planner.openPlan(planner.state.plans[1].id);
    planner.openPage('plans');
    choose(planner, 'Works', 'Take off the map');
    planner.flush();
    const stored = () => planner.store.load().plans[1];
    expect(stored()).toMatchObject({ ...placed, isTrial: true, nodes: [209], built, ...links });
    expect(choicesOf(planner, 'Works').map((c) => c.name)).toEqual([
      'Rename',
      'Merge into…',
      'Copy as quick plan',
      'Delete',
    ]);
    planner.state.toast!.action!.run();
    planner.flush();
    expect(stored()).toMatchObject({ ...placed, isTrial: false, nodes: [209], built });
  });

  test('a copy is a new quick plan with nothing built', () => {
    const built = { wire: { machines: [{ machine: 'Constructor', count: 1, shards: 0 }] } };
    const planner = plannerWith(wire('A', { ...placed, nodes: [209], built }), wire('B'));
    planner.openPage('plans');
    choose(planner, 'A', 'Copy as quick plan');
    expect(names(planner)).toEqual({ factories: ['A'], quick: ['A copy', 'B'] });
    expect(planner.state.plans[2]).toMatchObject({ site: null, nodes: [], built: {} });
  });
});

describe('deleting all quick plans', () => {
  test('keeps what a factory needs, also through another quick plan, and is one step to undo', () => {
    const planner = plannerWith(
      wire('Spare 1'),
      wire('Works', { ...placed, ...from('needed') }),
      { ...wire('needed'), goals: [goal('copperingot', 60)], bring: { copperore: [{ from: 'deeper' }] } },
      { ...wire('deeper'), goals: [goal('concrete', 60)] },
      wire('Spare 2', from('Spare 1')),
    );
    const before = planner.state.plans;
    planner.openPage('plans');
    listOf(planner).quickActions![0].run();
    expect(names(planner)).toEqual({ factories: ['Works'], quick: ['deeper', 'needed'] });
    expect(listOf(planner).quickActions, 'nothing is left to delete').toBeNull();
    expect(listOf(planner).deleted!.label).toBe('Deleted 2 quick plans. Kept 2 that factories need.');
    listOf(planner).deleted!.undo();
    expect(planner.state.plans).toEqual(before);
  });
});

describe('the list of plans', () => {
  test('a deleted plan comes back in its place', () => {
    const planner = plannerWith(
      { name: 'A', goals: [goal('wire', 1)] },
      { name: 'B', goals: [goal('cable', 1)] },
      { name: 'C', goals: [goal('motor', 1)] },
    );
    const names = () => planner.state.plans.map((p) => p.name);
    planner.openPage('plans');
    choose(planner, 'B', 'Delete');
    expect(planner.state.page).toBe('plans');
    expect(names()).toEqual(['A', 'C']);
    listOf(planner).deleted!.undo();
    expect(names()).toEqual(['A', 'B', 'C']);
  });

  test('a deleted plan can still come back after a look at another one, but not in another group', () => {
    const planner = plannerWith({ name: 'A', goals: [goal('wire', 1)] }, { name: 'B', goals: [goal('cable', 1)] });
    planner.openPage('plans');
    choose(planner, 'B', 'Delete');
    planner.openPlan(planner.state.plans[0].id);
    planner.openPage('plans');
    listOf(planner).deleted!.undo();
    expect(planner.state.plans.map((p) => p.name)).toEqual(['A', 'B']);

    choose(planner, 'B', 'Delete');
    const { plan } = planner.state.deleted!.plans[0];
    const data = planner.store.load();
    planner.write({ ...data, plans: [...data.plans, plan] });
    expect(listOf(planner).deleted, 'someone else brought it back').toBeNull();

    choose(planner, 'B', 'Delete');
    planner.worlds.create('Other');
    expect(listOf(planner).deleted).toBeNull();
  });

  test('nothing is added once the last plan was deleted, also when plans come back', () => {
    const storage = new MemoryStorage();
    const planner = newPlanner({}, storage);
    const names = () => planner.store.load().plans.map((p) => p.name);
    planner.library.add([{ name: 'A', goals: [goal('wire', 1)] }]);
    planner.openPage('plans');
    choose(planner, 'A', 'Delete');
    listOf(planner).deleted!.undo();
    planner.setState({ dark: true });
    planner.flush();
    planner.openPage('settings');
    planner.openPage('plans');
    expect(names()).toEqual(['A']);
    expect(planner.store.load().dark).toBe(true);

    choose(planner, 'A', 'Delete');
    newPlanner({}, storage).library.add([{ name: 'From another tab', goals: [goal('cable', 1)] }]);
    planner.followStore();
    planner.openPage('plans');
    expect(names()).toEqual(['From another tab']);
  });

  test('the last plan can be deleted, and nothing takes its place', () => {
    const storage = new MemoryStorage();
    const planner = newPlanner({}, storage);
    planner.library.add([{ name: 'A', goals: [goal('wire', 1)] }]);
    planner.openPage('plans');
    choose(planner, 'A', 'Delete');
    const expectNone = (p: typeof planner) => {
      expect(p.state).toMatchObject({ page: 'plans', plans: [] });
      expect(buildView(p).plans!.first, 'asks what to make').not.toBeNull();
    };
    expectNone(planner);

    planner.openPage('settings');
    planner.setState({ dark: true });
    planner.openPage('plans');
    expectNone(planner);
    const reopened = newPlanner({}, storage);
    expect(reopened.state.dark).toBe(true);
    expectNone(reopened);

    planner.library.start('cable');
    expect(planner.state.plans.map((p) => p.goals[0].id)).toEqual(['cable']);
    expect(planner.state.page).toBeNull();
  });

  test('renaming works for the open plan and for another one', () => {
    const planner = plannerWith({ name: 'A', goals: [goal('wire', 1)] }, { name: 'B', goals: [goal('cable', 1)] });
    planner.openPage('plans');
    ['A', 'B'].forEach((name) => {
      choose(planner, name, 'Rename');
      const typed = () =>
        [...listOf(planner).factories, ...listOf(planner).quick].find((row) => row.renaming)!.renaming!;
      typed().type(`  New ${name} `);
      typed().finish();
    });
    planner.flush();
    expect(planner.store.load().plans.map((p) => p.name)).toEqual(['New A', 'New B']);
    expect(planner.planName).toBe('New A');
  });

  describe('renaming the open plan at its top', () => {
    const header = (planner: Planner) => buildView(planner).header;
    const rename = (planner: Planner, name: string) => {
      header(planner)
        .more!.choices.find((c) => c.name === 'Rename')!
        .run();
      header(planner).renaming!.type(name);
    };
    const open = () => plannerWith({ name: 'A', goals: [goal('wire', 1)] }, { name: 'B', goals: [goal('cable', 1)] });

    test.each(['flow', 'list', 'map'] as const)('stays on the view: %s', (tab) => {
      const planner = open();
      planner.showTab(tab);
      rename(planner, 'New');
      header(planner).renaming!.finish();
      expect(planner.state).toMatchObject({ page: null, tab, renaming: null });
      expect(header(planner).name).toBe('New');
    });

    test('only a plan of your own can be renamed there', () => {
      const planner = open();
      expect(header(planner).rename).not.toBeNull();
      planner.openPage('plans');
      expect(header(planner).rename).toBeNull();
      planner.visit({ goals: [goal('wire', 1)] });
      expect(header(planner).rename).toBeNull();
    });

    test('keeps what was typed when something else opens', () => {
      const planner = open();
      rename(planner, 'New');
      planner.openPlan(planner.state.plans[1].id);
      expect(header(planner)).toMatchObject({ name: 'B', renaming: null });
      rename(planner, 'Newer');
      planner.openPage('plans');
      expect(planner.state.renaming).toBeNull();
      expect(planner.store.load().plans.map((p) => p.name)).toEqual(['New', 'Newer']);
    });
  });
});
