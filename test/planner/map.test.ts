import { buildView } from '../../src/view';
import { describe, expect, test } from 'vitest';
import type { Planner } from '../../src/planner/Planner';
import type { ItemId } from '../../src/types';
import { NODES } from '../../src/data/world';
import { nodeOutput } from '../../src/map/siting';
import {
  alertsOf,
  detailsOf,
  expectSaneView,
  factoryOf,
  goal,
  listOf,
  mapOf,
  newPlanner,
  planById,
  plannerWith,
  shareWithOther,
  takeNearest,
} from '../helpers';

const nodesOf = (item: ItemId, count: number) => NODES.filter((n) => n.item === item).slice(0, count);
const at = (x: number, y: number) => ({ x, y });

/** Something from the menu of the open plan. */
const choose = (planner: Planner, name: string) =>
  buildView(planner)
    .header.more!.choices.find((c) => c.name === name)!
    .run();

/** A plan with nodes that were chosen by hand. */
const withNodes = (rate: number, count: number) =>
  newPlanner({
    goals: [goal('ironingot', rate)],
    site: at(0, 0),
    nodes: nodesOf('ironore', count).map((n) => n.index),
  });

const steel = (id: string, patch: object = {}) => ({
  id,
  name: id.toUpperCase(),
  goals: [goal('ironingot', 600)],
  site: at(-681, -1326),
  ...patch,
});

test('the nearest nodes leave out those of other factories, and can be undone', () => {
  const planner = plannerWith(steel('a'), steel('b'));
  const [a, b] = planner.state.plans.map((p) => p.id);
  expect(planner.state.nodes).toEqual([]);
  takeNearest(planner);
  const { nodes } = planner.state;
  expect(factoryOf(planner).needs[0].use!.isCovered).toBe(true);
  expect(planner.map.nearestNodes(), 'nothing nearer is left to pick').toBeNull();
  planner.undo();
  expect(planner.state.nodes).toEqual([]);
  planner.redo();
  planner.keepDraft();

  planner.openPlan(b);
  expect(planner.derive().owners).toEqual(Object.fromEntries(nodes.map((i) => [i, a])));
  takeNearest(planner);
  expect(planner.state.nodes.length).toBeGreaterThan(0);
  expect(planner.state.nodes.filter((i) => nodes.includes(i))).toEqual([]);
});

test('nodes only change when someone changes them', () => {
  const planner = plannerWith(steel('a'));
  takeNearest(planner);
  const { nodes } = planner.state;
  planner.change({ goals: [goal('ironingot', 6000)] });
  expectSaneView(planner);
  expect(factoryOf(planner).needs[0].use!.isCovered).toBe(false);
  planner.map.place(at(0, 0));
  expectSaneView(planner);
  expect(planner.state.nodes).toEqual(nodes);
});

test('a new place takes the nearest nodes, suggested or not', () => {
  const planner = plannerWith(steel('a', { site: null }));
  planner.map.place(at(0, 0));
  expect(factoryOf(planner).needs[0].use!.isCovered).toBe(true);
  planner.undo();
  expect(planner.state.nodes).toEqual([]);
  mapOf(planner).spots[0].pick();
  expect(factoryOf(planner).needs[0].use!.isCovered).toBe(true);
});

describe('a place on trial', () => {
  const mine = (planner: Planner) => mapOf(planner).pins.find((p) => p.isMine);

  test('shows its pin and nodes only with its plan, and reserves nothing', () => {
    const planner = plannerWith(steel('a', { site: null }), steel('b'));
    const [a, b] = planner.state.plans.map((p) => p.id);
    expect(factoryOf(planner)).toMatchObject({ trial: {}, progress: '', needs: [{ use: null }] });
    expect(mapOf(planner).settle).toBeNull();
    mapOf(planner).spots[0].pick();
    const { nodes, site } = planner.state;
    expect(nodes.length).toBeGreaterThan(0);
    expect(mapOf(planner).spots.map((s) => s.isOn)).toEqual([true, false, false]);
    expect(mine(planner)).toMatchObject({ isTrial: true, label: expect.stringContaining('on trial') as string });
    expect(planner.network.find(a)).toMatchObject({ at: null, nodes: [] });
    expectSaneView(planner);

    planner.map.showAll();
    expect(buildView(planner).map!.pins.map((p) => p.name)).toEqual(['B']);
    planner.map.openFactory(b);
    expect(planner.derive().owners).toEqual({});

    planner.map.openFactory(a);
    expect(planner.state).toMatchObject({ site, nodes, isTrial: true });
  });

  test('has its nodes picked again after every change, until one is chosen by hand', () => {
    const planner = plannerWith(steel('a', { site: null }), steel('b'));
    const [a, b] = planner.state.plans.map((p) => p.id);
    const picking = () => factoryOf(planner).trial!.picking!;
    mapOf(planner).spots[0].pick();
    const { nodes, site } = planner.state;
    const nearest = () => planner.map.nearestNodes();

    const finish = planner.beginDrag();
    planner.setState({ site: at(0, 0) });
    const moved = planner.state.nodes;
    expect(moved, 'already during the drag').not.toEqual(nodes);
    finish();
    planner.undo();
    expect(planner.state).toMatchObject({ site, nodes });
    planner.redo();
    expect(planner.state.nodes).toEqual(moved);
    planner.change({ goals: [goal('ironingot', 3000)] });
    expect(planner.state.nodes.length).toBeGreaterThan(moved.length);
    expect(nearest()).toBeNull();

    const [first, ...rest] = planner.state.nodes;
    planner.openPage('plans');
    planner.flush();
    expect(planById(planner, a).nodes, 'also behind another page').toEqual([first, ...rest]);
    planner.openPlan(b);
    planner.change({ nodes: [first] });
    planner.keepDraft();
    planner.map.openFactory(a);
    expect(planner.state.nodes, 'another factory has taken one since').not.toContain(first);

    mapOf(planner).selectNode(planner.state.nodes[0]);
    const byHand = planner.state.nodes;
    expect(picking().isOn).toBe(false);
    planner.map.place(at(900, 900));
    expect(planner.state.nodes).toEqual(byHand);
    picking().toggle();
    expect(nearest()).toBeNull();
    expect(planner.state.nodes).not.toEqual(byHand);

    mapOf(planner).settle!();
    const placed = planner.state.nodes;
    planner.setState({ site: at(0, 0) });
    expect(planner.state.nodes, 'a factory keeps its nodes').toEqual(placed);
  });

  test('can be moved with nodes chosen by hand, and is only final once it is placed', () => {
    const planner = plannerWith(steel('a', { site: null }), steel('b'));
    const [a, b] = planner.state.plans.map((p) => p.id);
    mapOf(planner).spots[0].pick();
    const { nodes } = planner.state;
    const [first, ...rest] = nodes;
    mapOf(planner).selectNode(first);
    expect(planner.state.nodes).toEqual(rest);
    planner.map.place(at(0, 0));
    expect(planner.state).toMatchObject({ site: at(0, 0), nodes: rest, isTrial: true });
    mapOf(planner).settle!();
    expect(planner.state.isTrial).toBe(false);
    expect(mapOf(planner)).toMatchObject({ settle: null, spots: [], panel: { factory: { trial: null } } });
    expect(mine(planner)!.isTrial).toBe(false);
    planner.undo();
    expect(planner.state).toMatchObject({ site: at(0, 0), isTrial: true });
    planner.redo();
    planner.openPlan(b);
    expect(planner.derive().owners).toEqual(Object.fromEntries(rest.map((i) => [i, a])));
  });

  test('says so when a factory has taken one of its nodes', () => {
    const planner = plannerWith(steel('a', { isTrial: true, nodes: [209] }), steel('b', { nodes: [209] }));
    expect(factoryOf(planner).sharedText).toBe('1 node also used by B');
  });
});

test('a plan that is taken off the map gives its nodes back, and undo puts it there again', () => {
  const planner = plannerWith(steel('a', { nodes: [209] }), steel('b'));
  const [a] = planner.state.plans.map((p) => p.id);
  const pins = () => buildView(planner).map!.pins.map((p) => p.name);
  planner.map.openFactory(a);
  choose(planner, 'Take off the map');
  expect(planner.state, 'its place stays as a trial').toMatchObject({ selected: true, isTrial: true, nodes: [209] });
  expect(pins().sort()).toEqual(['A', 'B']);
  planner.map.offerPlace(null);
  expect(planner.derive().owners).toEqual({});
  expect(pins()).toEqual(['B']);
  planner.state.toast!.action!.run();
  expect(planner.state).toMatchObject({ isTrial: false, nodes: [209] });
  expect(pins().sort()).toEqual(['A', 'B']);
});

describe('without a selected factory', () => {
  const overview = (planner: Planner) => {
    planner.map.showAll();
    return buildView(planner).map!;
  };

  test('all factories are the same, and one can be selected and left again', () => {
    const planner = plannerWith(steel('a', { nodes: [209] }), steel('b'), steel('c', { site: null }));
    const map = overview(planner);
    expect(map.panel).toMatchObject({ overview: { title: '2 factories', newPlan: null }, factory: null });
    expect(map.pins.map((p) => [p.name, p.isMine])).toEqual([
      ['A', false],
      ['B', false],
    ]);
    expect(Object.keys(planner.derive().owners), 'also of the plan that was open last').toEqual(['209']);
    expect(buildView(planner).header).toMatchObject({ name: 'Map', hasUndo: false, more: null, main: null });

    map.pins[1].open();
    expect(planner.state.title).toBe('B');
    expect(buildView(planner).map!.panel.factory).not.toBeNull();
    expect(planner.map.stepBack()).toBe(true);
    expect(planner.route).toEqual({ at: 'map', group: null, id: null });
    expect(planner.map.stepBack()).toBe(false);
  });

  test('factories are found by what they make, use and are called, and the rest become dots', () => {
    const spread = Array.from({ length: 6 }, (_, i) => steel(`works ${i}`, { site: at(-2500 + 900 * i, 1500) }));
    const planner = plannerWith(
      { id: 'mine', name: 'Pit', goals: [goal('sulfur', 240)], site: at(-2000, -1500) },
      { id: 'user', name: 'Boom', goals: [goal('blackpowder', 30)], site: at(1500, -1500) },
      ...spread,
    );
    planner.setState({ width: 1440, height: 900 });
    const search = (text: string) => {
      overview(planner).panel.overview!.search!.type(text);
      const { pins, panel } = buildView(planner).map!;
      return {
        named: pins.filter((p) => !p.isDot).map((p) => p.name),
        groups: panel.overview!.found?.map((g) => [g.title, g.rows.map((r) => r.name)]),
      };
    };
    expect(search('Sulfur')).toEqual({
      named: ['Pit', 'Boom'],
      groups: [
        ['Makes', ['Pit']],
        ['Uses', ['Boom']],
      ],
    });
    expect(search('works 3').groups).toEqual([['By name', ['WORKS 3']]]);
    expect(search('nonsense')).toEqual({ named: [], groups: [] });
    expect(buildView(planner).map!.panel.overview!.emptyText).toContain('nonsense');
    expect(planner.map.stepBack(), 'Escape ends the search').toBe(true);
    expect(planner.state.mapQuery).toBe('');

    search('sulfur');
    buildView(planner).map!.panel.overview!.found![0].rows[0].open();
    expect(planner.state.title).toBe('Pit');
    planner.map.stepBack();
    expect(planner.state.mapQuery, 'the search goes on after a look at one of them').toBe('sulfur');
    planner.openPage('plans');
    expect(planner.state.mapQuery).toBe('');
  });

  test('the parts of all factories are listed with what is made, free and short, and lead to who makes and uses them', () => {
    const planner = plannerWith(
      { id: 'n', name: 'North', goals: [goal('ironplate', 60)], site: at(-2000, -1500) },
      { id: 's', name: 'South', goals: [goal('ironplate', 40)], site: at(-2000, 1500) },
      {
        id: 't',
        name: 'Taker',
        goals: [goal('reinforcedironplate', 15)],
        bring: { ironplate: [{ from: 'n' }] },
        site: at(1500, 0),
      },
      { id: 'q', name: 'Quick', goals: [goal('ironplate', 500)] },
    );
    planner.setState({ width: 1440, height: 900 });
    const panel = () => overview(planner).panel.overview!;
    const rows = (list: { name: string; amount: string }[]) => list.map((r) => [r.name, r.amount]);
    expect(rows(panel().parts!.short), 'what is free in the south does not help yet').toEqual([['Iron Plate', '30']]);
    const all = Object.fromEntries(panel().parts!.all.map((r) => [r.name, [r.text, r.amount]]));
    expect(all).toMatchObject({
      'Iron Plate': ['100/min', '40 free'],
      'Reinforced Iron Plate': ['15/min', '15 free'],
      Screws: ['180/min', '0 free'],
    });

    panel().parts!.short[0].open();
    expect(panel().parts).toBeNull();
    expect(panel().part).toMatchObject({ name: 'Iron Plate' });
    expect(panel().part!.groups.map((g) => [g.title, g.total, g.rows.map((r) => [r.name, r.rate, r.text])])).toEqual([
      [
        'Makes',
        '100/min',
        [
          ['North', '60/min', '0 free'],
          ['South', '40/min', '40 free'],
        ],
      ],
      ['Uses', '90/min', [['Taker', '90/min', '30 short']]],
    ]);
    expect(planner.map.stepBack(), 'Escape goes back to all parts').toBe(true);
    expect(panel().part).toBeNull();
    expect(panel().parts).not.toBeNull();
  });

  test('without room next to the map, the overview opens on top of it', () => {
    const planner = plannerWith(steel('a', { site: at(0, 0) }), steel('b', { site: at(900, 0) }));
    const overlay = () => overview(planner).panel.overlay;
    planner.setState({ width: 1440, height: 900 });
    expect(overlay()).toBeNull();
    planner.setState({ width: 900 });
    expect(overlay()).toMatchObject({ isOpen: false, name: 'Overview' });
    expect(planner.map.frame!.covered).toBe(0);
    overlay()!.open();
    overview(planner)
      .panel.overview!.parts!.all.find((r) => r.name === 'Iron Ingot')!
      .open();
    expect(planner.map.stepBack(), 'Escape closes it').toBe(true);
    expect(overlay()).toMatchObject({ isOpen: false, name: 'Iron Ingot' });
    expect(planner.hasTask).toBe(false);
    overlay()!.open();
    expect(planner.hasTask, 'it has its own step to go back').toBe(true);
    planner.dismiss();
    expect(overlay()).toMatchObject({ isOpen: false });
    overview(planner).pins[0].open();
    expect(mapOf(planner).panel.overlay, 'the selected factory keeps its panel').toBeNull();
    expect(planner.map.frame!.covered).toBeGreaterThan(0);
  });

  test('where names have no room, the largest factory keeps its own and the others are dots', () => {
    const crowd = [60, 6000, 60, 60, 60, 60].map((rate, i) =>
      steel(`f${i}`, { goals: [goal('ironingot', rate)], site: at(-681 + 12 * i, -1326) }),
    );
    const planner = plannerWith(...crowd);
    planner.setState({ width: 1440, height: 900 });
    const { pins } = overview(planner);
    expect(pins.map((p) => p.name)).toEqual(['F0', 'F1', 'F2', 'F3', 'F4', 'F5']);
    expect(pins.filter((p) => p.isDot).length).toBeGreaterThan(0);
    expect(pins[1].isDot).toBe(false);
    pins[5].open();
    expect(mapOf(planner).pins.find((p) => p.isMine)!.isDot, 'the selected one is always named').toBe(false);
  });

  test('a factory can be nothing but a mine', () => {
    const planner = plannerWith(steel('a'));
    planner.map.showAll();
    planner.map.offerPlace(at(500, 500));
    planner.openDialog('picker');
    planner.setState({ picking: 'new' });
    const picker = () => buildView(planner).picker!;
    picker().search('240 sulfur');
    picker()
      .groups[0].items.find((i) => i.name === 'Sulfur')!
      .pick();
    expect(planner.state.goals).toEqual([goal('sulfur', 240)]);
    expect(planner.state.site).not.toBeNull();
    expect(factoryOf(planner).needs.map((n) => n.name)).toEqual(['Sulfur']);
  });

  test('an empty map offers a new plan', () => {
    const planner = plannerWith(steel('a', { site: null }));
    overview(planner).panel.overview!.newPlan!();
    buildView(planner).picker!.groups[0].items[0].pick();
    expect(planner.state).toMatchObject({ page: null, site: null });
  });

  test('an empty place takes a new factory, which is selected then', () => {
    const planner = plannerWith(steel('a'));
    mapOf(planner);
    planner.map.offerPlace(at(100, 200));
    expect(planner.state.selected).toBe(false);
    buildView(planner).map!.offer!.start();
    planner.setState({ query: '30 motor' });
    buildView(planner).picker!.pickFirst();
    expect(planner.state).toMatchObject({
      page: 'map',
      selected: true,
      dialog: null,
      newAt: null,
      goals: [goal('motor', 30)],
      site: at(100, 200),
      isTrial: true,
      autoNodes: true,
    });
    expect(planner.state.plans).toHaveLength(2);
  });

  test('a free node is a place to start at, one that is used leads to its factory', () => {
    const planner = plannerWith(steel('a', { nodes: [209] }));
    overview(planner).selectNode(210);
    expect(planner.state.newAt).not.toBeNull();
    planner.map.stepBack();
    expect(planner.state.newAt).toBeNull();
    buildView(planner).map!.selectNode(209);
    planner.state.toast!.action!.run();
    expect(planner.state).toMatchObject({ title: 'A', selected: true });
  });
});

test('a selected factory is edited on the map, and undo works there and in the plan', () => {
  const planner = plannerWith(steel('a'), steel('b'));
  const [a] = planner.state.plans.map((p) => p.id);
  planner.map.openFactory(a);
  takeNearest(planner);
  const { nodes } = planner.state;
  expect(buildView(planner).header.undo).not.toBeNull();
  factoryOf(planner).open();
  expect(planner.route).toMatchObject({ at: 'plan', id: a });
  planner.undo();
  expect(planner.state.nodes).toEqual([]);
  planner.redo();
  planner.map.openFactory(a);
  planner.flush();
  expect(planById(planner, a).nodes).toEqual(nodes);
  expect(planner.canUndo, 'showing it on the map loses no step').toBe(true);
});

test('ores without a node are not decided, and only picked nodes that give too little are short', () => {
  const planner = plannerWith(steel('a', { goals: [goal('steelingot', 300)] }));
  const needs = () => factoryOf(planner).needs.map((n) => [n.text, n.use!.isCovered, n.use!.isUndecided]);
  expect(needs()).toEqual([
    ['0 of 300', false, true],
    ['0 of 300', false, true],
  ]);
  planner.change({ nodes: nodesOf('ironore', 1).map((n) => n.index), miner: 1 });
  expect(needs()[0]).toEqual([expect.stringMatching(/^\d+ of 300$/), false, false]);
  planner.showTab('flow');
  expect(alertsOf(planner)).toHaveLength(1);
});

test('a pin is outlined until everything is built', () => {
  const planner = plannerWith(steel('a'));
  const mine = () => mapOf(planner).pins[0];
  expect(mine(), 'nobody keeps track').toMatchObject({
    isUnfinished: false,
    label: expect.not.stringContaining('built') as string,
  });
  listOf(planner).steps[0].toggle();
  expect(mine()).toMatchObject({ isUnfinished: true, label: expect.stringContaining('1 of 2 steps built') as string });
  listOf(planner).buildAll!();
  expect(mine().isUnfinished).toBe(false);
  expect(mapOf(planner).panel.hasUnbuilt).toBe(false);
});

test('a mine is a factory that feeds two others', () => {
  const mine = { id: 'm', name: 'Mine', goals: [goal('ironore', 100)], site: at(500, 0) };
  const smelter = (id: string) => ({
    id,
    name: id,
    goals: [goal('ironingot', 60)],
    bring: { ironore: [{ from: 'm' }] },
    site: at(0, 0),
  });
  const planner = plannerWith(mine, smelter('One'), smelter('Two'));
  const factory = factoryOf(planner);
  expect(factory.needs.map((n) => [n.name, n.text])).toEqual([['Iron Ore', '0 of 100']]);
  expect(factory.exports.map((e) => [e.text, e.shortage])).toEqual([
    ['60 to One', '10 short'],
    ['60 to Two', '10 short'],
  ]);
  planner.change({ goals: [goal('ironore', 150)] });
  expect(factoryOf(planner).exports.map((e) => e.text)).toEqual(['60 to One', '60 to Two', '30 free']);
  mapOf(planner).pins[1].open();
  expect(factoryOf(planner), 'it needs no nodes of its own').toMatchObject({
    needs: [],
    imports: [{ name: 'Iron Ore', text: '60 from Mine' }],
  });
  expectSaneView(planner);
});

test('ore can be picked as a product, and brought in like any part', () => {
  const planner = newPlanner({ goals: [goal('ironingot', 60)] });
  expect(detailsOf(planner, 'ironore').supplier).not.toBeNull();
  planner.library.start('ironore');
  expect(planner.state.goals).toEqual([goal('ironore', 120)]);
  planner.openDialog('picker');
  planner.setState({ picking: 1, query: 'coal' });
  buildView(planner).picker!.pickFirst();
  expect(planner.state.goals.map((g) => g.id)).toEqual(['ironore', 'coal']);
  expectSaneView(planner);
});

test('a node of another factory cannot be taken, and leads to that factory', () => {
  const planner = plannerWith(steel('a', { nodes: [209] }), steel('b'));
  const [a, b] = planner.state.plans.map((p) => p.id);
  planner.openPlan(b);
  const { x, y } = NODES[209];
  planner.setState({ mapView: { k: 0.5, x: 700 - x * 0.5, y: 450 - y * 0.5 }, width: 1440, height: 900 });
  const map = mapOf(planner);
  expect(map.nodes.find((n) => n.index === 209)).toMatchObject({
    isUsed: true,
    label: expect.stringMatching(/a minute, used by A$/) as string,
  });
  map.selectNode(209);
  expect(planner.state.nodes).toEqual([]);
  expect(planner.state.toast!.text).toBe('A uses this node.');
  planner.state.toast!.action!.run();
  expect(planner.state.planId).toBe(a);
});

test('two factories that took the same node both keep it, and say who else uses it', () => {
  const planner = newPlanner({ ...steel('a', { nodes: [209, 210] }), planId: 'a' });
  planner.setState({ plans: [steel('b', { nodes: [209] }) as never] });
  expect(factoryOf(planner).sharedText).toBe('1 node also used by B');
  mapOf(planner).selectNode(209);
  expect(planner.state.nodes).toEqual([210]);
  expect(factoryOf(planner).sharedText).toBe('');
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
  factoryOf(planner).mining!.miners![2].pick();
  expect(planner.state.miner).toBe(3);
  planner.undo();
  expect(planner.state.miner).toBe(2);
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
  expect(panel.factory!.imports).toMatchObject([{ text: '60 from Plates', distance: '1.0 km', shortage: '10 short' }]);
  expect(roads).toHaveLength(1);
  expectSaneView(planner);

  mapOf(planner).pins[1].open();
  expect(factoryOf(planner).exports).toMatchObject([
    { text: '60 to Frames', distance: '1.0 km', shortage: '10 short' },
  ]);

  const quickTaker = plannerWith(PLATES, FRAMES);
  expect(factoryOf(quickTaker).exports.map((e) => e.text)).toEqual(['50 free']);
  const quickSupplier = plannerWith({ ...FRAMES, site: at(0, 0) }, { ...PLATES, site: null });
  expect(factoryOf(quickSupplier).imports).toMatchObject([{ text: '60 from Plates', distance: 'Quick plan' }]);
  expect(mapOf(quickSupplier).roads).toEqual([]);
});

describe('the lines between factories', () => {
  const frames = { id: 'x', name: 'Frames', goals: [goal('heavymodularframe', 1)], site: at(0, 0) };
  const works = { id: 'y', name: 'Works', goals: [goal('steelpipe', 500), goal('concrete', 40)], site: at(2500, 0) };
  const linked = { bring: { steelpipe: [{ from: 'y' }], concrete: [{ from: 'y' }] } };

  test('are one for each two factories, with the largest amount and how many more', () => {
    const planner = plannerWith({ ...frames, ...linked }, works);
    planner.setState({ mapView: 'world' });
    const [road, ...others] = mapOf(planner).roads;
    expect(others).toEqual([]);
    const { steelpipe, concrete } = planner.derive().solution.nodes;
    const largest = Math.max(steelpipe.brought, concrete.brought);
    expect(road).toMatchObject({
      isShort: false,
      isFaint: false,
      label: { text: `${largest}/min +1` },
    });
    expect(road.about).toMatch(/Concrete and .* Steel Pipe a minute from Works to Frames$/);

    planner.map.openFactory(planner.state.plans[1].id);
    mapOf(planner).roads[0].open();
    expect(planner.state.title, 'leads to the one that receives').toBe('Frames');
  });

  test('are red where the supplier makes too little', () => {
    const planner = plannerWith(
      { ...frames, ...linked },
      { ...works, goals: [goal('steelpipe', 500), goal('concrete', 1)] },
    );
    expect(mapOf(planner).roads[0]).toMatchObject({
      isShort: true,
      about: expect.stringMatching(/Concrete short$/) as string,
    });
  });

  test('are side by side for two that supply each other, and faint when another factory is selected', () => {
    const planner = plannerWith(
      { ...frames, bring: { steelpipe: [{ from: 'y' }] } },
      { ...works, goals: [goal('steelpipe', 500), goal('motor', 2)], bring: { rotor: [{ from: 'x' }] } },
      { name: 'Third', goals: [goal('cable', 1)], site: at(0, 2000) },
    );
    const { roads } = mapOf(planner);
    expect(roads).toHaveLength(2);
    expect(new Set(roads.map((r) => r.path)).size).toBe(2);
    expect(roads.map((r) => r.isFaint)).toEqual([false, false]);
    planner.map.openFactory(planner.state.plans[2].id);
    expect(mapOf(planner).roads.map((r) => r.isFaint)).toEqual([true, true]);
    planner.map.showAll();
    expect(buildView(planner).map!.roads.map((r) => r.isFaint)).toEqual([false, false]);
    expectSaneView(planner);
  });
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
  expect(factoryOf(planner).imports.map((t) => t.text)).toEqual(['60 from Plates', 'Deleted plan']);
});

test('chosen nodes show what they could make, without becoming limits', () => {
  const planner = withNodes(5, 2);
  const output = nodesOf('ironore', 2).reduce((sum, n) => sum + nodeOutput(n, 2), 0);
  const makeMost = () => factoryOf(planner).makeMost!();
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
  factoryOf(planner).makeMost!();
  planner.visit({ name: 'Friend', goals: [goal('ironingot', 900)] });
  expect(planner.state.trial).toBeNull();
  expect(planner.limits()).toEqual({});
});

test('too few nodes chosen by hand are named on the flowchart, with a way to the map', () => {
  const planner = withNodes(5000, 1);
  planner.setState({ tab: 'flow' });
  const alert = alertsOf(planner).find((a) => a.note === 'from the nodes you picked')!;
  alert.go();
  expect(planner.state).toMatchObject({ page: 'map', selected: true });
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
  const speeds = () => factoryOf(planner).mining!.speeds;
  const pick = () => takeNearest(planner);
  pick();
  const { length } = planner.state.nodes;
  expect(speeds().map((s) => [s.name, s.isOn])).toEqual([
    ['100%', true],
    ['150%', false],
    ['200%', false],
    ['250%', false],
  ]);
  speeds()[3].pick();
  pick();
  expect(planner.state.nodes.length).toBeLessThan(length);
  expect(factoryOf(planner).needs[0].use!.isCovered).toBe(true);
  expect(factoryOf(planner).mining!.text).toMatch(/^[\d,]+ MW, \d+ power shards, up to 2[0-9]+%$/);
  expectSaneView(planner);
  planner.undo();
  planner.undo();
  expect([planner.state.minerSpeed, planner.state.nodes.length]).toEqual([1, length]);
});

test('"Max output" is done once the plan makes as much as rounding allows', () => {
  const planner = withNodes(60, 1);
  const makeMost = () => factoryOf(planner).makeMost;
  planner.change({ goals: [goal('motor', 1)] });
  planner.change({
    goals: [goal('motor', 1)],
    nodes: ['ironore', 'copperore', 'coal'].map((id) => nodesOf(id, 1)[0].index),
  });
  makeMost()!();
  buildView(planner).limits!.apply();
  expect(makeMost()).toBeNull();
});

test('"Max output" is done once the smallest product is rounded, whatever the others could still give', () => {
  const planner = withNodes(60, 1);
  planner.change({ goals: [goal('screws', 300), goal('ironrod', 100)], nodes: [209], minerSpeed: 2.5 });
  factoryOf(planner).makeMost!();
  buildView(planner).limits!.apply();
  expect(factoryOf(planner).makeMost).toBeNull();
});

test('"Max output" counts what faster miners give', () => {
  const planner = withNodes(5, 2);
  planner.change({ minerSpeed: 2 });
  const output = nodesOf('ironore', 2).reduce((sum, n) => sum + nodeOutput(n, 2, 2), 0);
  factoryOf(planner).makeMost!();
  buildView(planner).limits!.apply();
  expect(planner.state.goals).toEqual([goal('ironingot', output)]);
});

test('miners count toward the power once the factory has a place', () => {
  const planner = newPlanner({ goals: [goal('ironingot', 240)] });
  const alone = planner.derive().power;
  expect(alone).toBe(planner.derive().solution.power);
  planner.openDialog('power');
  expect(buildView(planner).power!.note).toContain('Without miners and extractors');
  planner.change({ site: at(-681, -1326) });
  expect(planner.derive().power, 'unknown until it has nodes').toBe(alone);
  takeNearest(planner);
  const { power, mining } = planner.derive();
  expect(power).toBeCloseTo(alone + mining.power, 9);
  const dialog = buildView(planner).power!;
  expect(dialog.steps.map((s) => s.name).sort()).toEqual(['Iron Ingot', 'Iron Ore']);
  expect(dialog.speeds[0].power, 'also in the preview').toBe(dialog.summary.split(',')[0]);
});

test('the miner speed travels with a shared plan, and one that makes no sense counts as 100%', async () => {
  const planner = newPlanner({ goals: [goal('ironingot', 240)], site: at(0, 0), minerSpeed: 1.5 });
  buildView(planner);
  expect((await shareWithOther(planner)).state.minerSpeed).toBe(1.5);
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
    site: at(0, 0),
    nodes: nodesOf('ironore', 1).map((n) => n.index),
  });
  planner.setState({ tab: 'list' });
  const source = (name: string) => buildView(planner).list!.sources.find((s) => s.name === name)!;
  expect(source('Iron Ore').shortage).toMatch(/^[\d.]+ short$/);
  expect(source('Coal').what).toBe('About 3 Miners Mk.2 at 83.3%');
  expect(source('Coal').shortage, 'not decided yet').toBe('');
  const { mining, power, solution } = planner.derive();
  const iron = mining.items.find((m) => m.id === 'ironore')!;
  expect(power - solution.power, 'miners without a node take no power').toBeCloseTo(iron.power, 9);
  expect(alertsOf(planner).some((a) => JSON.stringify(a).includes('Iron Ore'))).toBe(true);
});

test('a factory that is deleted on the map is gone there, and can be brought back', () => {
  const planner = plannerWith(
    { name: 'One', goals: [goal('cable', 30)], site: at(0, 0) },
    { name: 'Two', goals: [goal('wire', 30)], site: at(500, 0) },
  );
  const { planId } = planner.state;
  planner.map.openFactory(planId);
  const names = () => mapOf(planner).pins.map((p) => p.name);
  const remove = buildView(planner).header.more!.choices.find((c) => c.name === 'Delete')!;
  const { view } = mapOf(planner);
  remove.run();
  expect(planner.isOnMap).toBe(true);
  expect(planner.isPlanOpen).toBe(false);
  expect(mapOf(planner).view, 'the map stays where it was').toEqual(view);
  expect(names()).toEqual(['Two']);
  expect(planner.state.toast?.text).toBe('Deleted One.');
  planner.state.toast!.action!.run();
  expect(names().sort()).toEqual(['One', 'Two']);
});
