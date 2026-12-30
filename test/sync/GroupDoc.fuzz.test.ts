import { expect, test } from 'vitest';
import * as Y from 'yjs';
import { emptyPlan, packPlan, type SavedPlan } from '../../src/plan/content';
import { isSame } from '../../src/store/content';
import type { GroupContent } from '../../src/store/shared';
import { GroupDoc } from '../../src/sync/GroupDoc';
import { gameWith, goal, standing } from '../helpers';

/** Always the same numbers, so that a failure can be repeated. */
const randomFrom = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const IDS = ['a', 'b', 'c', 'd'];
const PARTS = ['ironplate', 'ironrod', 'motor'];
const EMPTY: GroupContent = { plans: [], game: null, owned: {}, gear: { belt: 0, pipe: 0, miner: 2, overlap: 0 } };
const planFor = (id: string, item = 'cable', amount = 5): SavedPlan => ({
  id,
  name: id,
  ...packPlan(emptyPlan([goal(item, amount)])),
});

/** Adds a product, takes one out or changes an amount. */
function editGoals(goals: SavedPlan['goals'], random: () => number) {
  const id = PARTS[Math.floor(random() * PARTS.length)];
  if (random() < 0.3 && goals.some((g) => g.id !== id)) return goals.filter((g) => g.id !== id);
  const changed = goal(id, 1 + Math.floor(random() * 100));
  return goals.some((g) => g.id === id) ? goals.map((g) => (g.id === id ? changed : g)) : [...goals, changed];
}

/** What people do to their plans, at random. */
function edit(content: GroupContent, random: () => number): GroupContent {
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  const id = pick(IDS);
  const n = 1 + Math.floor(random() * 100);
  const { plans } = content;
  const plan = plans.find((p) => p.id === id);
  const change = (patch: Partial<SavedPlan>) => ({
    ...content,
    plans: plans.map((p) => (p.id === id ? { ...p, ...patch } : p)),
  });
  return pick([
    () => (plan ? content : { ...content, plans: [...plans, planFor(id, pick(PARTS), n)] }),
    () => ({ ...content, plans: plans.filter((p) => p.id !== id) }),
    () => ({ ...content, plans: plans.slice().reverse() }),
    () => change({ name: `Name ${n}` }),
    () => change({ site: { x: n, y: n, auto: false }, nodes: [n] }),
    () => change({ speed: pick([1, 2]) }),
    () => (plan ? change({ goals: editGoals(plan.goals, random) }) : content),
    () => change({ pos: { ironingot: { x: n, y: n } } }),
    () => ({ ...content, game: gameWith([standing(`f${n}`, `Factory ${n}`)]) }),
    () => ({ ...content, game: null }),
  ])();
}
const isSameContent = (a: GroupContent, b: GroupContent) => isSame(a, b);

test('whatever people do, connected or not, all of them end up with the same plans', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const random = randomFrom(seed);
    const start = new GroupDoc(new Y.Doc());
    start.write(EMPTY);
    const people = [1, 2, 3].map((clientID) => {
      const doc = Object.assign(new Y.Doc(), { clientID });
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(start.doc));
      return new GroupDoc(doc);
    });
    for (let round = 0; round < 8; round++) {
      people.forEach((person) => {
        for (let n = Math.floor(random() * 5); n > 0; n--) {
          person.write(edit(person.read(), random));
          // What was written is what comes back, also when it is read from the document itself.
          const [read, written] = [new GroupDoc(person.doc).read(), person.read()];
          if (!isSameContent(read, written)) expect(read).toEqual(written);
        }
      });
      if (random() < 0.5) continue;
      people.forEach((from) =>
        people.forEach((to) => {
          if (from !== to) Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)));
        }),
      );
    }
    people.forEach((from) => people.forEach((to) => Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc))));
    const [first, ...others] = people.map((p) => p.read());
    others.forEach((content) => {
      if (!isSameContent(content, first)) expect(content, `seed ${seed}`).toEqual(first);
    });
  }
});

test('what nobody touched stays the same objects', () => {
  const [one, two] = [new GroupDoc(new Y.Doc()), new GroupDoc(new Y.Doc())];
  const send = () => Y.applyUpdate(two.doc, Y.encodeStateAsUpdate(one.doc));
  const game = gameWith([standing('f', 'Factory')]);
  one.write({ ...EMPTY, plans: [planFor('a'), planFor('b')], game });
  send();
  const before = two.read();
  one.write({ ...one.read(), plans: [{ ...planFor('a'), name: 'New' }, planFor('b')] });
  send();
  const after = two.read();
  expect(after.plans[0].name).toBe('New');
  expect(after.plans[1]).toBe(before.plans[1]);
  expect(after.game).toBe(before.game);
});

test('what makes no sense in it is left out', () => {
  const doc = new GroupDoc(new Y.Doc());
  doc.write({ ...EMPTY, plans: [planFor('a')] });
  doc.doc.getMap('plans').set('odd', new Y.Map([['goals', 'x']]));
  doc.doc.getMap('plans').set('text', 'x');
  (doc.doc.getMap('info').get('all') as Y.Map<unknown>).set('order', [5, 'a', 'gone']);
  (doc.doc.getMap('info').get('all') as Y.Map<unknown>).set('game', { factories: 'x' });
  const { plans, game } = new GroupDoc(doc.doc).read();
  expect(plans.map((p) => p.id)).toEqual(['a']);
  expect(game?.factories ?? []).toEqual([]);
});
