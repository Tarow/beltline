import { expect, test } from 'vitest';
import { Store } from '../../src/store/Store';
import { worldKey } from '../../src/store/WorldIndex';
import type { Planner } from '../../src/planner/Planner';
import { goal, keepWorld, MemoryStorage, newPlanner } from '../helpers';

const twoPlans = () => ({
  cur: 'a',
  plans: [
    { id: 'a', name: 'A', goals: [goal('cable', 5)] },
    { id: 'b', name: 'B', goals: [goal('wire', 5)] },
  ],
});
const storageWith = (data: Parameters<typeof keepWorld>[1]) => {
  const storage = new MemoryStorage();
  keepWorld(storage, data);
  return storage;
};

test('edits survive switching plans when the storage is full', () => {
  const storage = storageWith(twoPlans());
  const planner = newPlanner({}, storage);
  storage.limit = 10;
  planner.change({ goals: [goal('cable', 77)] });
  planner.flush();
  expect(planner.state.saveFailing).toBe(true);
  planner.openPlan('b');
  planner.openPlan('a');
  expect(planner.state.goals).toEqual([goal('cable', 77)]);

  storage.limit = Infinity;
  planner.change({ goals: [goal('cable', 78)] });
  planner.flush();
  expect(planner.state.saveFailing).toBe(false);
  expect(new Store(storage).load().plans[0].goals).toEqual([goal('cable', 78)]);
});

test('without storage, plans last until the page closes', () => {
  const planner = newPlanner({}, null);
  planner.library.start('motor');
  planner.library.start('cable');
  expect(planner.state.saveFailing).toBe(true);
  expect(planner.store.load().plans).toHaveLength(planner.state.plans.length);
});

test('stored text that cannot be read is set aside, never overwritten', () => {
  const broken = '{"plans":[{"id":"a","goa';
  const storage = storageWith({ plans: [] });
  storage.setItem(worldKey('w'), broken);
  const planner = newPlanner({}, storage);
  expect(planner.state.toast?.action, 'the player can download it').toBeTruthy();
  planner.library.start('motor');
  expect(storage.getItem(`damaged-${worldKey('w')}`)).toBe(broken);
  expect(new Store(storage).load().plans).toHaveLength(1);
});

test('one bad plan does not take the others with it', () => {
  const { plans } = twoPlans();
  const odd = [null, { id: 5, goals: [] }, { id: 'c', name: { x: 1 }, goals: [goal('wire', 1)] }];
  const store = new Store(storageWith({ plans: [...odd, ...plans] }));
  expect(store.load().plans.map((p) => [p.id, p.name])).toEqual([
    ['c', ''],
    ['a', 'A'],
    ['b', 'B'],
  ]);
});

test('two open tabs do not wipe each other’s plans', () => {
  const storage = storageWith(twoPlans());
  const [first, second] = [newPlanner({}, storage), newPlanner({}, storage)];
  second.library.start('motor');
  first.change({ goals: [goal('cable', 50)] });
  first.flush();
  const { plans } = new Store(storage).load();
  expect(plans.map((p) => p.goals[0].id)).toEqual(['cable', 'wire', 'motor']);
  expect(plans[0].goals[0].text).toBe('50');
});

test('an older tab does not take back whether it is light or dark', () => {
  const storage = storageWith(twoPlans());
  const [first, second] = [newPlanner({}, storage), newPlanner({}, storage)];
  second.setState({ dark: true });
  second.flush();
  first.change({ speed: 2 });
  first.flush();
  expect(new Store(storage).load().dark).toBe(true);
  expect(first.state.dark).toBe(true);
});

test.each([
  ['going back to a plan', (planner: Planner) => void planner.openPlan('b')],
  ['closing it', (planner: Planner) => planner.leave()],
  ['opening a page', (planner: Planner) => planner.openPage('settings')],
])('what another tab sets while a plan from a link is open stays: %s', (_, close) => {
  const storage = storageWith(twoPlans());
  const [first, second] = [newPlanner({}, storage), newPlanner({}, storage)];
  first.visit({ name: 'Yours', goals: [goal('motor', 1)] });
  const set = { owned: { 'Iron Wire': 1 }, dark: true, gear: { ...second.state.gear, belt: 4 } };
  second.setState(set);
  second.flush();
  first.followStore();
  close(first);
  expect(first.state).toMatchObject(set);
  first.setState({ gear: { ...first.state.gear, pipe: 2 } });
  first.flush();
  expect(new Store(storage).load()).toMatchObject({ ...set, gear: { ...set.gear, pipe: 2 } });
});

test.each([
  ['starts a plan', (planner: Planner) => planner.library.start('screws')],
  ['copies one', (planner: Planner) => planner.library.copy('a', 'A')],
  [
    'renames one',
    (planner: Planner) => {
      planner.library.startRenaming('b', 'Z');
      planner.library.finishRenaming();
    },
  ],
])('what another tab has just set stays when this one %s before it hears of it', (_, act) => {
  const storage = storageWith(twoPlans());
  const [first, second] = [newPlanner({}, storage), newPlanner({}, storage)];
  const set = { owned: { 'Iron Wire': 1 }, dark: true, gear: { ...second.state.gear, belt: 4 } };
  second.setState(set);
  second.flush();
  act(first);
  first.followStore();
  first.setState({ title: 'New name' });
  first.flush();
  expect(new Store(storage).load()).toMatchObject(set);
});

test('closing a plan from a link leads back to the plan before it, whatever another tab has open', () => {
  const storage = storageWith(twoPlans());
  const [first, second] = [newPlanner({}, storage), newPlanner({}, storage)];
  first.visit({ name: 'Yours', goals: [goal('motor', 1)] });
  second.openPlan('b');
  first.followStore();
  first.leave();
  expect(first.state.title).toBe('A');
});

test('a setting that is not saved yet does not bring back a plan that was deleted', () => {
  const storage = storageWith(twoPlans());
  const [first, second] = [newPlanner({}, storage), newPlanner({}, storage)];
  first.setState({ gear: { ...first.state.gear, belt: 3 } });
  second.library.remove('a', 'A');
  first.followStore();
  first.flush();
  const { plans, gear } = new Store(storage).load();
  expect(plans.map((p) => p.id)).toEqual(['b']);
  expect(gear.belt).toBe(3);
  expect(first.state.toast?.text).toBe('A was deleted in another tab.');
});

test('a card that was held when its plan was deleted is not held in the next one', () => {
  const storage = storageWith(twoPlans());
  const [first, second] = [newPlanner({}, storage), newPlanner({}, storage)];
  first.beginDrag();
  first.setState({ drag: 'wire', pos: { wire: { x: 1, y: 1 } } });
  first.flush();
  second.library.remove('a', 'A');
  first.followStore();
  expect(first.state.title).toBe('B');
  expect(first.state.drag).toBeNull();
});

test('undo takes back what was unlocked here, and leaves what another tab unlocked', () => {
  const storage = storageWith(twoPlans());
  const [first, second] = [newPlanner({}, storage), newPlanner({}, storage)];
  first.change({ owned: { 'Iron Wire': 1 } });
  first.flush();
  second.followStore();
  second.change({ owned: { ...second.state.owned, 'Cast Screws': 1 } });
  second.flush();
  first.followStore();
  expect(first.state.owned).toEqual({ 'Iron Wire': 1, 'Cast Screws': 1 });
  first.undo();
  first.flush();
  expect(new Store(storage).load().owned).toEqual({ 'Cast Screws': 1 });
  first.redo();
  first.flush();
  expect(new Store(storage).load().owned).toEqual({ 'Iron Wire': 1, 'Cast Screws': 1 });
});

test('what was read stays when the browser forgets it while the page is open', () => {
  const storage = new MemoryStorage();
  const planner = newPlanner({}, storage);
  ['cable', 'wire', 'motor'].forEach((item) => planner.library.start(item));
  storage.clear();
  planner.change({ speed: 2 });
  planner.flush();
  expect((JSON.parse(storage.getItem(worldKey(planner.worlds.open.id))!) as { plans: unknown[] }).plans).toHaveLength(
    3,
  );
});
