import { expect, test } from 'vitest';
import * as Y from 'yjs';
import { emptyPlan, packPlan, type SavedPlan } from '../../src/plan/content';
import { mergeContent } from '../../src/store/content';
import { GroupDoc } from '../../src/sync/GroupDoc';
import { goal } from '../helpers';

const plan = (id: string, patch: Partial<SavedPlan> = {}): SavedPlan => ({
  id,
  name: id,
  ...packPlan(emptyPlan([goal('ironplate', 10)])),
  ...patch,
});

test('what someone wrote into a plan that is gone does not come back with the next one', () => {
  const [one, two] = [new GroupDoc(new Y.Doc()), new GroupDoc(new Y.Doc())];
  const exchange = () => {
    Y.applyUpdate(two.doc, Y.encodeStateAsUpdate(one.doc));
    Y.applyUpdate(one.doc, Y.encodeStateAsUpdate(two.doc));
  };
  const put = (who: GroupDoc, plans: SavedPlan[]) => who.write({ ...who.read(), plans });
  one.write({ plans: [plan('f')], owned: {}, gear: { belt: 0, pipe: 0, miner: 2 } });
  exchange();
  put(one, []);
  put(two, [plan('f', { bring: { ironingot: [] } })]);
  exchange();
  expect(two.read().plans).toEqual([]);
  put(one, [plan('f', { goals: [goal('motor', 3)] })]);
  exchange();
  expect(two.read().plans).toEqual(one.read().plans);
  expect(two.read().plans[0].bring).toEqual({});
});

test('changes from two sides end up together, field by field', () => {
  const before = { plans: [plan('a'), plan('b')] };
  const mine = { plans: [plan('a', { name: 'Mine' }), plan('b'), plan('c')] };
  const theirs = { plans: [plan('d'), plan('a', { speed: 2 })] };
  const merged = mergeContent(before, mine, theirs);
  expect(merged.plans.map((p) => p.id).sort()).toEqual(['a', 'c', 'd']);
  expect(merged.plans.find((p) => p.id === 'a')).toMatchObject({ name: 'Mine', speed: 2 });
  expect(mergeContent(before, before, theirs)).toBe(theirs);
});
