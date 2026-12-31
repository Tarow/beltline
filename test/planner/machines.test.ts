import { expect, test } from 'vitest';
import { buildView } from '../../src/view';
import { detailsOf, goal, listOf, newPlanner, nodeOf, plannerWith } from '../helpers';

const rods = (amount: number, patch: object = {}) => newPlanner({ goals: [goal('ironrod', amount)], ...patch });
const stepOf = (planner: ReturnType<typeof newPlanner>) =>
  listOf(planner).steps.find((s) => s.name === 'Iron Rod')!.what;

test('a step says how many machines it needs at 100%', () => {
  // One constructor makes 15 a minute.
  const texts = [139.5, 150, 4.5, 15, 135.1].map((amount) => stepOf(rods(amount)));
  expect(texts, 'and is never too few').toEqual([
    '9.3 Constructors',
    '10 Constructors',
    '0.3 Constructors',
    '1 Constructor',
    '9.1 Constructors',
  ]);
  const { title, clock } = detailsOf(rods(139.5), 'ironrod').machines!;
  expect([title, clock]).toEqual(['9.3 Constructors', '10 at 93%']);
});

test('a number or speed that someone has picked is shown', () => {
  const planner = rods(139.5);
  detailsOf(planner, 'ironrod').machines!.count!.more();
  expect(stepOf(planner)).toBe('11 Constructors at 84.5%');
  detailsOf(planner, 'ironrod').machines!.count!.fewer!();
  expect(stepOf(planner)).toBe('9.3 Constructors');
  expect(stepOf(rods(135, { speed: 2.5 }))).toBe('4 Constructors at 225%, 3 shards each');
});

test('what stands already is counted in whole machines', () => {
  const planner = rods(139.5, {
    built: { ironrod: { recipe: 'Iron Rod', machines: [{ machine: 'Constructor', count: 4, shards: 0 }] } },
  });
  expect(nodeOf(planner, 'ironrod').made!.count).toBe(10);
  expect(stepOf(planner)).toBe('4 of 10 Constructors built');
});

test('fuel says how many generators it can power', () => {
  const planner = newPlanner({
    goals: [goal('turbofuel', 240), goal('uraniumfuelrod', 1), goal('compactedcoal', 100)],
  });
  expect(detailsOf(planner, 'turbofuel').generators).toMatchObject({
    title: 'Powers 32 Fuel-Powered Generators',
    power: '8,000 MW',
    extra: '',
  });
  expect(detailsOf(planner, 'uraniumfuelrod').generators).toMatchObject({
    title: 'Powers 5 Nuclear Power Plants',
    extra: 'needs 1,200 Water, leaves 50 Uranium Waste',
  });
  expect(buildView(planner).setup.goals.map((g) => g.powers)).toEqual([
    'Powers 32 generators',
    'Powers 5 generators',
    'Powers 14 generators',
  ]);
  expect(detailsOf(planner, 'sulfur').generators).toBeNull();
});

test('fuel that is used up in the plan or taken by another powers nothing', () => {
  const maker = { id: 'maker', name: 'Maker', goals: [goal('turbofuel', 240), goal('packagedturbofuel', 20)] };
  expect(detailsOf(plannerWith(maker), 'turbofuel').generators!.power).toBe('8,000 MW');
  const taker = {
    id: 'taker',
    name: 'Taker',
    goals: [goal('packagedturbofuel', 60)],
    bring: { turbofuel: [{ from: 'maker' }] },
    site: { x: 0, y: 0 },
  };
  expect(detailsOf(plannerWith(maker, taker), 'turbofuel').generators).toMatchObject({
    title: 'Powers 24 Fuel-Powered Generators',
    power: '6,000 MW',
  });
});
