// @vitest-environment node
import { expect, test } from 'vitest';
import * as Y from 'yjs';
import { GroupSizes } from '../../server/GroupSizes';

test('counts what a group holds, and not everything that was ever changed', () => {
  const sizes = new GroupSizes(5000);
  const group = new Y.Doc();
  const write = (text: string) => {
    const copy = new Y.Doc();
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(group));
    const before = Y.encodeStateVector(copy);
    copy.getMap('plans').set('a', text);
    const change = Y.encodeStateAsUpdate(copy, before);
    const isTaken = sizes.hasRoom(group, change);
    if (isTaken) Y.applyUpdate(group, change);
    return isTaken;
  };
  for (let i = 0; i < 20; i++) expect(write('x'.repeat(1000)), `change ${i}`).toBe(true);
  expect(write('x'.repeat(6000))).toBe(false);
  expect(write('small')).toBe(true);
});

test('a full group can be made smaller', () => {
  const sizes = new GroupSizes(5000);
  const group = new Y.Doc();
  group.getMap('plans').set('a', 'x'.repeat(4900));
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(group));
  const before = Y.encodeStateVector(copy);
  copy.getMap('plans').delete('a');
  copy.getMap('log').set('b', 'Deleted a plan. '.repeat(20));
  expect(sizes.hasRoom(group, Y.encodeStateAsUpdate(copy, before))).toBe(true);
});
