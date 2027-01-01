import { expect, test } from 'vitest';
import type { Unlocked } from '../../src/types';
import type { Planner } from '../../src/planner/Planner';
import { goal, MemoryStorage, newPlanner, plannerWith } from '../helpers';

const rods = { id: 'a', name: 'Rods', goals: [goal('ironrod', 30)] };
const unlock = (planner: Planner, owned: Unlocked) => planner.takeSettings(owned, planner.state.gear);

test('undoing a change to a plan keeps the recipes that a save brought since', () => {
  const planner = plannerWith(rods);
  planner.change({ speed: 2 });
  unlock(planner, { 'Cast Screws': 1 });
  planner.undo();
  planner.flush();
  expect(planner.state.speed).toBe(1);
  expect(planner.store.load().owned).toEqual({ 'Cast Screws': 1 });
  planner.redo();
  expect(planner.state).toMatchObject({ speed: 2, owned: { 'Cast Screws': 1 } });
});

test('unlocking a recipe can still be undone after a save brought others', () => {
  const planner = plannerWith(rods);
  planner.change({ owned: { 'Iron Wire': 1 } });
  unlock(planner, { 'Iron Wire': 1, 'Cast Screws': 1 });
  planner.undo();
  planner.flush();
  expect(planner.store.load().owned).toEqual({ 'Cast Screws': 1 });
});

test('opening a backup adds to what a save has unlocked and what can be built', async () => {
  const planner = newPlanner({}, new MemoryStorage());
  planner.takeSettings({ 'Iron Wire': 1 }, { ...planner.state.gear, belt: 5, miner: 3 });
  const { id, name } = planner.worlds.open;
  const world = { id, name, plans: [rods], owned: { 'Cast Screws': 1 }, gear: { belt: 1, pipe: 1, miner: 1 } };
  await planner.library.openFile(new File([JSON.stringify({ worlds: [world] })], 'plans.json'));
  planner.flush();
  expect(planner.store.load()).toMatchObject({
    owned: { 'Iron Wire': 1, 'Cast Screws': 1 },
    gear: { belt: 5, pipe: 1, miner: 3 },
  });
});
