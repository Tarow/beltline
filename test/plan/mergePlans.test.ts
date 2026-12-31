import { expect, test } from 'vitest';
import { isUsablePlan, sourcesIn, type UncheckedPlan } from '../../src/plan/content';
import { writeBackup } from '../../src/store/backup';
import { NO_GEAR } from '../../src/store/Store';
import type { Unlocked } from '../../src/types';
import { deletePlan, gameWith, goal, newPlanner, plannerWith, standing } from '../helpers';

const add = (planner: ReturnType<typeof newPlanner>, plans: UncheckedPlan[]) => planner.library.add(plans);
const openBackup = (planner: ReturnType<typeof newPlanner>, plans: UncheckedPlan[], owned: Unlocked) =>
  planner.library.openFile(new File([JSON.stringify({ plans, owned })], 'plans.json'));

test('plans are added once and never replace what is there', async () => {
  const planner = newPlanner();
  await openBackup(
    planner,
    [
      { name: 'One', goals: [goal('motor', 5)] },
      { name: 'Two', goals: [goal('cable', 5)] },
    ],
    { 'Cast Screws': 1 },
  );
  expect(planner.state.owned).toEqual({ 'Cast Screws': 1 });
  expect(planner.state.plans).toHaveLength(2);
  await openBackup(
    planner,
    [
      { name: 'One', goals: [goal('motor', 5)] },
      { name: 'One', goals: [goal('motor', 6)] },
    ],
    { 'Iron Wire': 1 },
  );
  expect(planner.state.plans.map((p) => p.name)).toEqual(['One', 'Two', 'One']);
  expect(planner.state.owned, 'only a new browser takes them over').toEqual({ 'Cast Screws': 1 });
  expect(planner.state.plans.every(isUsablePlan)).toBe(true);
});

test('a plan is the same in whatever order its steps were ticked and set', () => {
  const step = { machines: [{ machine: 'Constructor', count: 1, shards: 0 }] };
  const inOrder = (items: string[]) => ({
    name: 'One',
    goals: [goal('reinforcedironplate', 5)],
    built: Object.fromEntries(items.map((id) => [id, step])),
    pace: Object.fromEntries(items.map((id) => [id, 0.5])),
  });
  const planner = plannerWith(inOrder(['screws', 'ironplate', 'ironrod']));
  add(planner, [inOrder(['ironplate', 'ironrod', 'screws'])]);
  expect(planner.state.plans).toHaveLength(1);
});

test('a plan that was only built further or tidied up is still the same', () => {
  const step = { recipe: 'Screws', machines: [{ machine: 'Constructor', count: 1, shards: 0 }] };
  const plates = {
    id: 'b',
    name: 'Plates',
    goals: [goal('reinforcedironplate', 10)],
    bring: { screws: [{ from: 'a' }] },
  };
  const plans = [{ id: 'a', name: 'Screws', goals: [goal('screws', 120)] }, plates];
  const planner = plannerWith(...plans);
  const [screws] = planner.state.plans;
  planner.openPlan(screws.id);
  planner.change({ built: { screws: step }, pos: { screws: { x: 5, y: 5 } } });
  planner.flush();
  add(planner, plans);
  expect(planner.state.plans).toHaveLength(2);
  expect(planner.state.plans[0].built).toEqual({ screws: step });

  const other = plannerWith(...plans);
  add(other, planner.state.plans);
  expect(
    other.state.plans.map((p) => p.built),
    'what is built comes along',
  ).toEqual([{ screws: step }, {}]);
});

test('of two plans that look the same, each keeps what is built', () => {
  const built = { cable: { recipe: 'Cable', machines: [{ machine: 'Constructor', count: 1, shards: 0 }] } };
  const plan = { name: 'Cable', goals: [goal('cable', 30)] };
  const planner = plannerWith({ ...plan, built }, plan);
  add(planner, [plan, { ...plan, built }]);
  expect(planner.state.plans.map((p) => p.built)).toEqual([built, {}]);
});

test('a supplier that is alone after the move gives whatever is needed', () => {
  const planner = newPlanner();
  const sources = [{ from: 'p', rate: 20 }, { from: 'gone' }];
  add(planner, [
    { name: 'X', goals: [goal('reinforcedironplate', 10)], bring: { ironplate: sources } },
    { id: 'p', name: 'P', goals: [goal('ironplate', 100)] },
  ]);
  const [x, p] = planner.state.plans;
  expect(sourcesIn(x, 'ironplate')).toEqual([{ from: p.id }]);
});

test('moving to a new browser brings the unlocked recipes along', async () => {
  const planner = newPlanner();
  planner.openPage('plans');
  await openBackup(planner, [{ name: 'Moved', goals: [goal('cable', 9)] }], { 'Iron Wire': 1 });
  expect(planner.state.plans.map((p) => p.name)).toEqual(['Moved']);
  expect(planner.state.owned).toEqual({ 'Iron Wire': 1 });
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
    { id: 'm1', name: 'M', goals: [goal('motor', 64)], bring: { steelingot: [{ from: 's1' }] } },
    { id: 'm2', name: 'M', goals: [goal('motor', 64)], bring: { steelingot: [{ from: 's2' }] } },
  ];
  const withText = (text: string) => planner.store.load().plans.filter((p) => p.goals[0].text === text);
  const expectLinked = () =>
    expect(
      withText('64')
        .map((p) => sourcesIn(p, 'steelingot')[0].from)
        .sort(),
    ).toEqual([withText('62')[0].id, withText('63')[0].id].sort());
  add(planner, [file[0], file[1], file[3]]);
  add(planner, file);
  expectLinked();
  deletePlan(planner, withText('62')[0].id);
  add(planner, file);
  expectLinked();
});

test('a plan with several suppliers is only added once', () => {
  const planner = newPlanner();
  const file: UncheckedPlan[] = [
    { id: 'a', name: 'A', goals: [goal('ironplate', 20)] },
    { id: 'b', name: 'B', goals: [goal('ironplate', 30)] },
    {
      id: 'c',
      name: 'C',
      goals: [goal('reinforcedironplate', 5)],
      bring: { ironplate: [{ from: 'a', rate: 10 }, { from: 'b' }] },
    },
  ];
  add(planner, file);
  add(planner, file);
  expect(planner.state.plans.map((p) => p.name)).toEqual(['A', 'B', 'C']);
});

test('an added plan never takes parts from itself', () => {
  const planner = plannerWith({ id: 'x', name: 'Rotors', goals: [goal('rotor', 10)] });
  add(planner, [{ id: 'q', name: 'Loop', goals: [goal('motor', 5)], bring: { rotor: [{ from: 'q' }] } }]);
  const loop = planner.state.plans.find((p) => p.name === 'Loop')!;
  expect(loop.bring).toEqual({ rotor: true });
});

test('a file with an odd name in one plan still opens', async () => {
  const planner = newPlanner();
  const plans = [
    { id: 'a', name: 42, goals: [goal('wire', 7)] },
    { id: 'b', name: 'Fine', goals: [goal('cable', 7)] },
    { id: 'c', goals: 'nothing' },
  ];
  await planner.library.openFile(new File([JSON.stringify({ plans })], 'plans.json'));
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
  expect(planner.state.plans.map((p) => p.minerSpeed)).toEqual([1, 2.5]);
});

test('an older backup leaves a part that comes from a factory in the save alone', async () => {
  const planner = plannerWith(
    { id: 'a', name: 'Frames', goals: [goal('modularframe', 5)], bring: { reinforcedironplate: [{ from: 'b' }] } },
    { id: 'b', name: 'Plates', goals: [goal('reinforcedironplate', 10)] },
  );
  planner.setGame(gameWith([standing('works', 'Works')]));
  const older = writeBackup(planner.store.load());
  planner.supply.setSource('reinforcedironplate', 'works');
  planner.flush();
  await planner.library.restoreFile(new File([older], 'older.json'));
  expect(planner.state.plans.find((p) => p.name === 'Frames')!.bring.reinforcedironplate).toEqual([{ from: 'works' }]);
});
