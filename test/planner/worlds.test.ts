import { beforeEach, describe, expect, test } from 'vitest';
import type { Planner } from '../../src/planner/Planner';
import { Store } from '../../src/store/Store';
import { writeBackup } from '../../src/store/backup';
import { INDEX_KEY, worldKey } from '../../src/store/WorldIndex';
import { buildView } from '../../src/view';
import { goal, keepWorld, MemoryStorage, newPlanner } from '../helpers';

let storage: MemoryStorage;
beforeEach(() => void (storage = new MemoryStorage()));

const header = (planner: Planner) => buildView(planner).header;
const switcher = (planner: Planner) => buildView(planner).nav.world;
const listed = (planner: Planner) => {
  planner.openPage('settings');
  return buildView(planner).settings!.worlds;
};
const rowOf = (planner: Planner, world: string) => listed(planner).rows.find((w) => w.name === world)!;
const pick = (planner: Planner, world: string, name: string) =>
  rowOf(planner, world)
    .more!.find((c) => c.name === name)!
    .run();
/** Goes through the dialog that asks for a name. */
const typeName = (planner: Planner, name: string) => {
  buildView(planner).world!.form!.type(name);
  buildView(planner).world!.form!.submit!();
};
const addPlan = (planner: Planner, name: string) => planner.library.add([{ name, goals: [goal('wire', 1)] }]);
const plansOf = (planner: Planner) => planner.state.plans.map((p) => p.name);
const namesOf = (planner: Planner) => planner.worlds.list.map((w) => w.name);
/** One world with a plan, and a second one that is open. */
const withTwo = () => {
  const planner = newPlanner({}, storage);
  addPlan(planner, 'Rods');
  listed(planner).create();
  typeName(planner, 'Solo');
  return planner;
};

describe('someone with a single world', () => {
  test('never has to think about it', () => {
    const planner = newPlanner({}, storage);
    expect(header(planner)).toMatchObject({ name: 'Plans', more: null });
    expect(listed(planner).rows).toMatchObject([{ name: 'My world', isOpen: true, more: null }]);
    addPlan(planner, 'Rods');
    expect(header(planner).name).toBe('Plans');
    expect(switcher(planner)).toBeNull();
    planner.openPage('settings');
    expect(buildView(planner).settings).toMatchObject({ gameAbout: '', backupAbout: '' });
    planner.saveImport.ask();
    expect(buildView(planner).save!.into).toBe('');
  });
  test('only has it stored once there is something in it', () => {
    const planner = newPlanner({}, storage);
    planner.openPage('settings');
    planner.setState({ dark: true });
    planner.flush();
    expect(new Store(storage).index.read()).toMatchObject({ worlds: [], dark: true });
    addPlan(planner, 'Rods');
    expect(new Store(storage).index.read().worlds).toMatchObject([{ name: 'My world' }]);
  });
  test('gets the same one in two tabs', () => {
    const [one, two] = [newPlanner({}, storage), newPlanner({}, storage)];
    addPlan(one, 'Rods');
    addPlan(two, 'Plates');
    one.followStore();
    expect(namesOf(one)).toEqual(['My world']);
    expect(plansOf(one)).toEqual(['Rods', 'Plates']);
  });
  test('sees its name once it has one', () => {
    const planner = newPlanner({}, storage);
    addPlan(planner, 'Rods');
    pick(planner, 'My world', 'Rename');
    typeName(planner, '  Solo ');
    expect(switcher(planner)!.name).toBe('Solo');
    expect(newPlanner({}, storage).worlds.open.name).toBe('Solo');
  });
});

describe('several worlds', () => {
  test('have nothing in common but the theme', async () => {
    const planner = withTwo();
    expect(planner.state).toMatchObject({ page: 'settings', dialog: null, plans: [] });
    expect(switcher(planner)!.name).toBe('Solo');
    const gear = { belt: 5, pipe: 2, miner: 3 as const };
    planner.takeSettings({ 'Iron Wire': 1 }, gear);
    planner.setState({ dark: true });
    addPlan(planner, 'Plates');
    await planner.worlds.go(planner.worlds.list[0].id);
    expect(plansOf(planner)).toEqual(['Rods']);
    expect(planner.state).toMatchObject({ owned: {}, gear: { belt: 0 }, dark: true });
    await planner.worlds.go(planner.worlds.list[1].id);
    expect(plansOf(planner)).toEqual(['Plates']);
    expect(planner.state).toMatchObject({ owned: { 'Iron Wire': 1 }, gear });
  });
  test('are switched in the settings without leaving them', async () => {
    const planner = withTwo();
    for (const name of ['My world', 'My world', 'Solo']) {
      rowOf(planner, name).open();
      await expect.poll(() => switcher(planner)!.name).toBe(name);
      expect(planner.state.page).toBe('settings');
      expect(listed(planner).rows.filter((w) => w.isOpen)).toMatchObject([{ name }]);
    }
  });
  test('are switched from a plan to the list, because the other one has no such plan', async () => {
    const planner = withTwo();
    planner.library.start('motor');
    expect(planner.isPlanOpen).toBe(true);
    await planner.worlds.go(planner.worlds.list[0].id);
    expect(planner.state.page).toBe('plans');
  });
  test('are switched in the corner, which stays on the world map', async () => {
    const planner = withTwo();
    planner.openPage('map');
    const { choices } = switcher(planner)!;
    expect(choices.map((c) => c.name)).toEqual(['My world', 'Solo', 'New world']);
    expect(choices.slice(0, 2)).toMatchObject([{ isOn: false }, { isOn: true }]);
    choices[0].run();
    await expect.poll(() => switcher(planner)!.name).toBe('My world');
    expect(header(planner).name).toBe('World map');
  });
  test('keep what was not saved yet, and the way back stays in its world', async () => {
    const planner = withTwo();
    planner.library.start('motor');
    planner.change({ speed: 2 });
    const id = planner.state.planId;
    await planner.worlds.go(planner.worlds.list[0].id);
    expect(planner.canUndo).toBe(false);
    await planner.worlds.go(planner.worlds.list[1].id);
    expect(planner.state.plans.find((p) => p.id === id)?.speed).toBe(2);
  });
  test('say which one is meant, also when a name is taken', () => {
    const planner = withTwo();
    planner.worlds.create('Solo');
    expect(namesOf(planner)).toEqual(['My world', 'Solo', 'Solo 2']);
    planner.worlds.rename('My world');
    expect(planner.worlds.open.name).toBe('My world 2');
    planner.worlds.rename('My world 2');
    expect(planner.worlds.open.name, 'its own').toBe('My world 2');
    planner.openPage('settings');
    expect(buildView(planner).settings!.gameAbout).toBe('Only for My world 2.');
    planner.saveImport.ask();
    expect(buildView(planner).save!.into).toBe('Goes into My world 2.');
  });
  test('open where each was left, the last one first', () => {
    const planner = withTwo();
    addPlan(planner, 'Plates');
    planner.flush();
    const again = newPlanner({}, storage);
    expect(again.worlds.open.name).toBe('Solo');
    expect(again.state.title).toBe('Plates');
  });
  test('open the one that was picked last, also if nothing was changed in it', async () => {
    const planner = withTwo();
    rowOf(planner, 'My world').open();
    await expect.poll(() => planner.worlds.open.name).toBe('My world');
    expect(newPlanner({}, storage).worlds.open.name).toBe('My world');
    rowOf(planner, 'Solo').open();
    await expect.poll(() => planner.worlds.open.name).toBe('Solo');
    expect(newPlanner({}, storage).worlds.open.name).toBe('Solo');
  });
  test('can be renamed and deleted without opening them', () => {
    const planner = withTwo();
    addPlan(planner, 'Plates');
    const { id } = planner.worlds.list[0];
    pick(planner, 'My world', 'Rename');
    typeName(planner, 'Solo');
    expect(namesOf(planner)).toEqual(['Solo 2', 'Solo']);
    pick(planner, 'Solo 2', 'Delete');
    const { question } = buildView(planner).world!;
    expect(question).toMatchObject({ title: 'Delete Solo 2?' });
    expect(question!.text).toContain('1 plan,');
    question!.buttons[0].run();
    expect(namesOf(planner)).toEqual(['Solo']);
    expect(planner.state).toMatchObject({ page: 'settings', dialog: null });
    expect(plansOf(planner)).toEqual(['Plates']);
    expect(storage.getItem(worldKey(id))).toBeNull();
  });
  test('can be different ones in two tabs', () => {
    const one = withTwo();
    const two = newPlanner({}, storage);
    void two.worlds.switchTo(two.worlds.list[0].id);
    addPlan(one, 'Plates');
    addPlan(two, 'Screws');
    one.followStore();
    expect(plansOf(one)).toEqual(['Plates']);
    expect(plansOf(two)).toEqual(['Rods', 'Screws']);
  });
});

describe('deleting a world', () => {
  test('asks first, and opens another one', () => {
    const planner = withTwo();
    addPlan(planner, 'Plates');
    const { id } = planner.worlds.open;
    pick(planner, 'Solo', 'Delete');
    const { question } = buildView(planner).world!;
    expect(question).toMatchObject({ title: 'Delete Solo?' });
    expect(question!.text).toContain('1 plan,');
    question!.cancel();
    expect(plansOf(planner)).toEqual(['Plates']);
    pick(planner, 'Solo', 'Delete');
    buildView(planner).world!.question!.buttons[0].run();
    expect(namesOf(planner)).toEqual(['My world']);
    expect(plansOf(planner)).toEqual(['Rods']);
    expect(storage.getItem(worldKey(id))).toBeNull();
  });
  test('leaves a fresh one after the last', () => {
    const planner = newPlanner({}, storage);
    addPlan(planner, 'Rods');
    planner.worlds.remove();
    expect(planner.state).toMatchObject({ page: 'plans', plans: [] });
    expect(namesOf(planner)).toEqual(['My world']);
    expect(newPlanner({}, storage).store.isSound, 'it was no accident').toBe(true);
  });
  test('in another tab does not bring it back', () => {
    const one = withTwo();
    addPlan(one, 'Plates');
    const two = newPlanner({}, storage);
    one.worlds.remove();
    two.setState({ title: 'Changed' });
    two.flush();
    two.worlds.follow();
    expect(two.state.toast?.text).toBe('Solo was deleted in another tab.');
    expect(plansOf(two)).toEqual(['Rods']);
    expect(new Store(storage).index.read().worlds).toHaveLength(1);
  });
});

describe('what is stored', () => {
  test('a damaged world leaves the others alone', async () => {
    const planner = withTwo();
    addPlan(planner, 'Plates');
    const broken = planner.worlds.open.id;
    storage.setItem(worldKey(broken), '{"plans":[{');
    const again = newPlanner({}, storage);
    expect(again.store.isSound).toBe(false);
    expect(again.state.toast?.action?.label).toBe('Download it');
    await again.worlds.go(again.worlds.list[0].id);
    expect(plansOf(again)).toEqual(['Rods']);
    expect(storage.getItem(`damaged-${worldKey(broken)}`)).toBe('{"plans":[{');
  });
  test.each([null, '{"worlds'])('without the list (%s), the worlds are still found', (text) => {
    withTwo();
    if (text) storage.setItem(INDEX_KEY, text);
    else storage.removeItem(INDEX_KEY);
    const planner = newPlanner({}, storage);
    expect(namesOf(planner)).toEqual(['My world', 'My world 2']);
    expect(plansOf(planner)).toEqual(['Rods']);
  });
  test('a list that could not be written keeps what another tab added', () => {
    const one = withTwo();
    const two = newPlanner({}, storage);
    storage.limit = 10;
    one.worlds.rename('Alone');
    storage.limit = Infinity;
    two.worlds.create('Third');
    one.worlds.rename('By myself');
    expect(new Store(storage).index.read().worlds.map((w) => w.name)).toEqual(['My world', 'By myself', 'Third']);
  });
});

describe('a backup', () => {
  const fileOf = (planner: Planner) => new File([writeBackup(planner.worlds.forBackup)], 'plans.json');

  test('brings all worlds to an empty browser', async () => {
    const planner = withTwo();
    planner.takeSettings({ 'Iron Wire': 1 }, planner.state.gear);
    addPlan(planner, 'Plates');
    const other = newPlanner({}, new MemoryStorage());
    await other.library.openFile(fileOf(planner));
    expect(namesOf(other)).toEqual(['My world', 'Solo']);
    expect(other.state).toMatchObject({ page: 'plans', note: 'Added My world and Solo.' });
    expect(plansOf(other)).toEqual(['Rods']);
    await other.worlds.go(other.worlds.list[1].id);
    expect(plansOf(other)).toEqual(['Plates']);
    expect(other.state.owned).toEqual({ 'Iron Wire': 1 });
  });
  test('adds to worlds that are here already, and replaces nothing', async () => {
    const planner = withTwo();
    addPlan(planner, 'Plates');
    const file = fileOf(planner);
    planner.library.removeQuick();
    addPlan(planner, 'Screws');
    planner.takeSettings({ 'Iron Wire': 1 }, planner.state.gear);
    await planner.library.openFile(file);
    expect(namesOf(planner)).toEqual(['My world', 'Solo']);
    expect(plansOf(planner)).toEqual(['Screws', 'Plates']);
    expect(planner.state.owned).toEqual({ 'Iron Wire': 1 });
    expect(planner.state.note).toBe('Added 1 plan. 1 plan was already here.');
  });
  test('says nothing about worlds to someone who has one', async () => {
    keepWorld(storage, { plans: [{ id: 'a', name: 'Rods', goals: [goal('wire', 1)] }] });
    const other = newPlanner({}, new MemoryStorage());
    await other.library.openFile(fileOf(newPlanner({}, storage)));
    expect(other.state.note).toBe('Added 1 plan.');
  });
});
