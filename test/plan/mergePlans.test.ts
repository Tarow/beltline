import { expect, test } from 'vitest';
import { isUsablePlan } from '../../src/plan/content';
import type { UncheckedPlan } from '../../src/plan/content';
import { writeBackup } from '../../src/store/backup';
import { NO_GEAR } from '../../src/store/Store';
import { deletePlan, gameWith, goal, newPlanner, plannerWith, standing } from '../helpers';

const add = (planner: ReturnType<typeof newPlanner>, plans: UncheckedPlan[], owned?: string[]) =>
  planner.library.add(plans, owned);

test('plans are added once and never replace what is there', () => {
  const planner = newPlanner();
  add(
    planner,
    [
      { name: 'One', goals: [goal('motor', 5)] },
      { name: 'Two', goals: [goal('cable', 5)] },
    ],
    ['Cast Screws', 'constructor'],
  );
  expect(planner.state).toMatchObject({ owned: { 'Cast Screws': 1 }, title: 'One' });
  expect(planner.state.plans).toHaveLength(2);
  add(
    planner,
    [
      { name: 'One', goals: [goal('motor', 5)] },
      { name: 'One', goals: [goal('motor', 6)] },
    ],
    ['Iron Wire'],
  );
  expect(planner.state.plans.map((p) => p.name)).toEqual(['One', 'Two', 'One']);
  expect(planner.state.owned, 'only a new browser takes them over').toEqual({ 'Cast Screws': 1 });
  expect(planner.state.plans.every(isUsablePlan)).toBe(true);
});

test('moving to a new browser brings the unlocked recipes along', () => {
  const planner = newPlanner();
  planner.library.open();
  add(planner, [{ name: 'Moved', goals: [goal('cable', 9)] }], ['Iron Wire']);
  expect(planner.state.plans.map((p) => p.name)).toEqual(['Moved']);
  expect(planner.state).toMatchObject({ owned: { 'Iron Wire': 1 }, title: 'Moved' });
});

test('a backup brings along what can be built, but only to a new browser', async () => {
  const sender = plannerWith({ name: 'Iron', goals: [goal('ironingot', 60)] });
  sender.setState({ gear: { belt: 4, pipe: 1, miner: 3, overlap: 0 } });
  sender.flush();
  const file = () => new File([writeBackup(sender.store.load())], 'plans.json');

  const fresh = newPlanner();
  await fresh.library.openFile(file());
  expect(fresh.state.gear).toEqual({ belt: 4, pipe: 1, miner: 3, overlap: 0 });
  expect(fresh.store.load().gear).toEqual(fresh.state.gear);

  const used = plannerWith({ name: 'Mine', goals: [goal('cable', 60)] });
  await used.library.openFile(file());
  expect(used.state.gear).toEqual(NO_GEAR);
});

test('factories that differ only in their place are kept apart', () => {
  const planner = newPlanner();
  const goals = [goal('ironingot', 60)];
  const at = (x: number, y: number) => ({ name: '', goals, site: { x, y, auto: true }, nodes: [] });
  const count = () => planner.store.load().plans.filter((p) => p.goals[0].id === 'ironingot').length;
  add(planner, [at(150, 480)]);
  const before = count();
  add(planner, [at(150, 480), at(-900, 1350)]);
  expect(count()).toBe(before + 1);
  add(planner, [at(150, 480), at(-900, 1350)]);
  expect(count(), 'the same file twice adds nothing').toBe(before + 1);

  add(planner, [{ name: 'Later placed', goals }]);
  add(planner, [{ ...at(150, 480), name: 'Later placed' }]);
  const later = planner.store.load().plans.filter((p) => p.name === 'Later placed');
  expect(
    later.map((p) => p.site?.x),
    'a plan without a place takes it over',
  ).toEqual([150]);
});

test('twins are paired up first', () => {
  const planner = newPlanner();
  const goals = [goal('ironingot', 61)];
  const site = { x: 150, y: 480, auto: true };
  add(planner, [{ id: 'a', name: 'A', goals, site }]);
  add(planner, [
    { id: 'u', name: 'A', goals },
    { id: 'a', name: 'A', goals, site },
  ]);
  const placed = planner.store.load().plans.filter((p) => p.goals[0].text === '61');
  expect(placed.map((p) => !!p.site)).toEqual([true, false]);

  add(planner, [{ name: 'Mk', goals, miner: 3 }]);
  const count = planner.store.load().plans.length;
  for (let i = 0; i < 2; i++) add(planner, [{ name: 'Mk', goals, site: { ...site, x: 400 } }]);
  expect(planner.store.load().plans).toHaveLength(count);
});

test('links to a restored supplier are repaired', () => {
  const planner = newPlanner();
  const file: UncheckedPlan[] = [
    { id: 's1', name: 'S1', goals: [goal('steelingot', 62)] },
    { id: 's2', name: 'S2', goals: [goal('steelingot', 63)] },
    { id: 'm1', name: 'M', goals: [goal('motor', 64)], bring: { steelingot: 's1' } },
    { id: 'm2', name: 'M', goals: [goal('motor', 64)], bring: { steelingot: 's2' } },
  ];
  const withText = (text: string) => planner.store.load().plans.filter((p) => p.goals[0].text === text);
  const expectLinked = () =>
    expect(
      withText('64')
        .map((p) => p.bring.steelingot)
        .sort(),
    ).toEqual([withText('62')[0].id, withText('63')[0].id].sort());
  add(planner, [file[0], file[1], file[3]]);
  add(planner, file);
  expectLinked();
  deletePlan(planner, withText('62')[0].id);
  add(planner, file);
  expectLinked();
});

test('an added plan never takes parts from itself', () => {
  const planner = plannerWith({ id: 'x', name: 'Rotors', goals: [goal('rotor', 10)] });
  add(planner, [{ id: 'q', name: 'Loop', goals: [goal('motor', 5)], bring: { rotor: 'q' } }]);
  const loop = planner.state.plans.find((p) => p.name === 'Loop')!;
  expect(Object.values(loop.bring ?? {})).not.toContain(loop.id);
});

test('a file with an odd name in one plan still opens', async () => {
  const planner = newPlanner();
  const plans = [
    { id: 'a', name: 42, goals: [goal('wire', 7)] },
    { id: 'b', name: 'Fine', goals: [goal('cable', 7)] },
    { id: 'c', goals: 'nothing' },
  ];
  await planner.library.openFile(new File([JSON.stringify({ v: 1, plans })], 'plans.json'));
  expect(planner.state.openError).toBe('');
  expect(planner.state.plans.map((p) => p.goals[0].id)).toEqual(['wire', 'cable']);
});

test('a file without plans is refused with a reason', async () => {
  const planner = newPlanner();
  for (const text of ['', '{}', 'null', '{"plans":[]}']) {
    planner.setState({ openError: '' });
    await planner.library.openFile(new File([text], 'x.json'));
    expect(planner.state.openError).toContain("isn't a backup from this app");
  }
});

test('without a place, another miner speed makes it another plan', () => {
  const planner = plannerWith({ name: 'Iron', goals: [goal('ironingot', 300)] });
  add(planner, [{ name: 'Iron', goals: [goal('ironingot', 300)], minerSpeed: 2.5 }]);
  expect(planner.state.plans.map((p) => p.minerSpeed)).toEqual([undefined, 2.5]);
});

test('an older backup leaves a part that comes from a factory in the save alone', async () => {
  const planner = plannerWith(
    { id: 'a', name: 'Frames', goals: [goal('modularframe', 5)], bring: { reinforcedironplate: 'b' } },
    { id: 'b', name: 'Plates', goals: [goal('reinforcedironplate', 10)] },
  );
  planner.setGame(gameWith([standing('works', 'Works')]));
  const older = writeBackup(planner.store.load());
  planner.supply.setSource('reinforcedironplate', 'works');
  planner.flush();
  await planner.library.restoreFile(new File([older], 'older.json'));
  expect(planner.state.plans.find((p) => p.name === 'Frames')!.bring.reinforcedironplate).toBe('works');
});
