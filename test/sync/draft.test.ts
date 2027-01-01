// @vitest-environment node
import { expect, test } from 'vitest';
import type { Map as YMap } from 'yjs';
import { describeEntry } from '../../src/view/dialogs/history';
import { goal, planById } from '../helpers';
import { roomOf, server, soon, startServer, together, type Person } from './people';

/** Both have the same factory open. It makes 10 cables. */
const atFactory = async () => {
  const people = await together();
  const { ada, ben, id } = people;
  ada.planner.openPlan(id);
  ada.planner.change({ goals: [goal('cable', 10)], site: { x: 1, y: 1 } });
  ada.planner.flush();
  await soon(() => expect(planById(ben.planner, id).site).not.toBeNull());
  ben.planner.openPlan(id);
  return people;
};
const make = ({ planner }: Person, amount: number) => {
  planner.change({ goals: [goal('cable', amount)] });
  planner.flush();
};
const amounts = ({ planner }: Person) => [planner.state.goals[0].text, planner.state.kept?.goals[0].text];
const lines = ({ sharing }: Person) => sharing.log.map(describeEntry);

test('a draft is seen by all, and so is who keeps it', async () => {
  const { ada, ben } = await atFactory();
  make(ada, 20);
  await soon(() => expect(amounts(ben)).toEqual(['20', '10']));
  ben.planner.keepDraft();
  ben.planner.flush();
  await soon(() => expect(amounts(ada)).toEqual(['20', '20']));
  expect(ada.planner.state.toast!.text).toBe('The changes to Smelter were kept on another device.');
  expect(lines(ada)).toContain('Kept the changes to Smelter');
});

test('who discards a draft is said as well, and can undo it for all', async () => {
  const { ada, ben } = await atFactory();
  make(ada, 20);
  await soon(() => expect(amounts(ben)).toEqual(['20', '10']));
  ben.planner.discardDraft();
  ben.planner.flush();
  await soon(() => expect(amounts(ada)).toEqual(['10', '10']));
  expect(ada.planner.state.toast!.text).toBe('The changes to Smelter were discarded on another device.');
  expect(lines(ada)).toContain('Discarded the changes to Smelter');
  ben.planner.undo();
  ben.planner.flush();
  await soon(() => expect(amounts(ada)).toEqual(['20', '10']));
});

test.each([
  ['kept', (p: Person) => p.planner.keepDraft(), '20'],
  ['discarded', (p: Person) => p.planner.discardDraft(), '10'],
])(
  'what someone changes without a connection stays a draft when the rest was %s',
  async (_, settle, kept) => {
    const { ada, ben } = await atFactory();
    make(ada, 20);
    await soon(() => expect(amounts(ben)).toEqual(['20', '10']));
    await server.close();
    await soon(() => expect(ben.sharing.open!.connection).not.toBe('online'));
    settle(ada);
    ada.planner.flush();
    ben.planner.change({ speed: 2 });
    ben.planner.flush();
    await startServer();
    await soon(() => {
      [ada, ben].forEach((p) => {
        expect(p.planner.state).toMatchObject({ speed: 2, kept: { speed: 1, goals: [goal('cable', kept)] } });
        expect(amounts(p)).toEqual([kept, kept]);
        expect(p.planner.isDraft).toBe(true);
      });
    });
  },
  15_000,
);

test('a factory from before there were drafts gets one with its first change', async () => {
  const { ada, ben, id } = await atFactory();
  const stored = (who: Person) => roomOf(who).plans.doc.getMap<YMap<unknown>>('plans').get(id)!;
  stored(ada).delete('kept');
  await soon(() => expect(stored(ben).has('kept')).toBe(false));
  make(ben, 20);
  await soon(() => expect(amounts(ada)).toEqual(['20', '10']));
});
