import { expect, test } from 'vitest';
import { DAMAGED_KEY, Store, STORAGE_KEY } from '../../src/store/Store';
import { goal, MemoryStorage, newPlanner } from '../helpers';

const twoPlans = () => ({
  v: 1,
  cur: 'a',
  plans: [
    { id: 'a', name: 'A', goals: [goal('cable', 5)] },
    { id: 'b', name: 'B', goals: [goal('wire', 5)] },
  ],
});
const storageWith = (data: unknown) => {
  const storage = new MemoryStorage();
  storage.setItem(STORAGE_KEY, typeof data === 'string' ? data : JSON.stringify(data));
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
  const broken = '{"v":1,"plans":[{"id":"a","goa';
  const storage = storageWith(broken);
  const planner = newPlanner({}, storage);
  expect(planner.state.toast?.action, 'the player can download it').toBeTruthy();
  planner.change({ goals: [goal('motor', 9)] });
  planner.flush();
  expect(storage.getItem(DAMAGED_KEY)).toBe(broken);
  expect(new Store(storage).load().plans).toHaveLength(1);
});

test('one bad plan does not take the others with it', () => {
  const { plans } = twoPlans();
  const odd = [null, { id: 5, goals: [] }, { id: 'c', name: { x: 1 }, goals: [goal('wire', 1)] }];
  const store = new Store(storageWith({ v: 1, plans: [...odd, ...plans] }));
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

test('what was read stays when the browser forgets it while the page is open', () => {
  const storage = new MemoryStorage();
  const planner = newPlanner({}, storage);
  ['cable', 'wire', 'motor'].forEach((item) => planner.library.start(item));
  storage.clear();
  planner.change({ speed: 2 });
  planner.flush();
  expect((JSON.parse(storage.getItem(STORAGE_KEY)!) as { plans: unknown[] }).plans).toHaveLength(3);
});
