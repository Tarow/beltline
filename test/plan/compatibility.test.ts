import { buildView } from '../../src/view';
import { expect, test } from 'vitest';
import { decodePlans } from '../../src/plan/shareCode';
import { STORAGE_KEY } from '../../src/store/Store';
import firstVersion from '../fixtures/firstVersion.json';
import { countOf } from '../../src/core/format';
import { wholeAmount } from '../../src/view/context';
import { MemoryStorage, newPlanner } from '../helpers';

const { stored, link, all, shown } = firstVersion;

/** The first version showed these numbers for this plan. */
const cardsOf = (planner: ReturnType<typeof newPlanner>) => {
  planner.setState({ tab: 'flow' });
  const { nodes } = planner.derive().solution;
  // It always showed whole machines.
  const noteOf = (id: string, note: string) => {
    const made = nodes[id].made;
    return made ? countOf(made.count, made.recipe.machine) : note;
  };
  return buildView(planner).chart!.cards.map((c) => [c.id, c.rate, noteOf(c.id, c.note)]);
};

/** The first version left miners out of the power, so this leaves them out too. */
const totalsOf = (planner: ReturnType<typeof newPlanner>) => {
  const { machines, ore } = buildView(planner).setup;
  return { machines, power: wholeAmount(planner.derive().solution.power), ore };
};

test('plans that the first version saved open unchanged', () => {
  const storage = new MemoryStorage();
  storage.setItem(STORAGE_KEY, stored);
  const planner = newPlanner({}, storage);
  expect(totalsOf(planner)).toEqual({ machines: shown.machines, power: shown.power, ore: shown.ore });
  expect(cardsOf(planner)).toEqual(shown.cards);
  expect(planner.state).toMatchObject({ gear: { belt: 3, pipe: 1 }, dark: true, miner: 3, nodes: [3, 7, 60] });

  planner.save();
  const before = JSON.parse(stored) as { plans: unknown[] };
  const after = JSON.parse(storage.getItem(STORAGE_KEY)!) as { plans: unknown[] };
  expect(after.plans, 'and are saved the same way').toEqual(before.plans);
});

test('a link from the first version still opens', async () => {
  const planner = newPlanner();
  planner.visit((await decodePlans(link)).plans[0]);
  expect(totalsOf(planner)).toEqual({ machines: shown.machines, power: shown.power, ore: shown.ore });
  expect(planner.state).toMatchObject({ title: 'Büro 🏭', site: { x: -681, y: -1326, auto: false }, miner: 3 });
});

test('copied text with all plans from the first version still opens', async () => {
  const planner = newPlanner();
  const { plans, owned } = await decodePlans(all);
  planner.library.add(plans, owned);
  expect(planner.state.plans.map((p) => p.name)).toEqual(['Büro 🏭', '']);
  expect(planner.state.bring.ironplate).toBe(planner.state.plans[1].id);
  expect(Object.keys(planner.state.owned).sort()).toEqual(['Cast Screws', 'Pure Iron Ingot', 'Rubber Concrete']);
});
