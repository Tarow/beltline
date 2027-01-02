import { expect, test } from 'vitest';
import { detailsOf, goal, listOf, newPlanner, nodeOf } from '../helpers';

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
