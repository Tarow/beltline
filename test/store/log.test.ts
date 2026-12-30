import { expect, test } from 'vitest';
import * as Y from 'yjs';
import { GroupDoc } from '../../src/sync/GroupDoc';
import { GroupLog } from '../../src/sync/GroupLog';
import { addToLog, type LogEntry } from '../../src/store/log';
import { emptyPlan, packPlan, type SavedPlan } from '../../src/plan/content';
import { NO_GEAR } from '../../src/store/Store';
import type { GroupContent } from '../../src/store/shared';
import { gameWith, goal } from '../helpers';

const plan = (id: string, patch: Partial<SavedPlan> = {}): SavedPlan => ({
  id,
  name: id.toUpperCase(),
  ...packPlan(emptyPlan([goal('motor', 5)])),
  ...patch,
});
const change = (doc: GroupDoc, patch: Partial<GroupContent>) => doc.write({ ...doc.read(), ...patch });
const ada = { id: 'ada', name: 'Ada' };
const rest = { game: null, owned: {}, gear: NO_GEAR };
const entry = (patch: Partial<LogEntry> = {}): LogEntry => ({
  at: 0,
  by: 'Ada',
  who: 'ada',
  id: 'a',
  is: 'plan',
  name: 'A',
  what: 'changed',
  fields: ['at'],
  ...patch,
});

test('the history says who did what', () => {
  const doc = new GroupDoc(new Y.Doc(), () => ada);
  doc.write({ plans: [plan('a')], ...rest });
  change(doc, { plans: [plan('a'), plan('b')] });
  change(doc, { plans: [plan('a', { site: { x: 1, y: 2, auto: true }, speed: 2 }), plan('b')] });
  change(doc, { gear: { belt: 3, pipe: 0, miner: 2, overlap: 0 } });
  change(doc, { gear: { belt: 3, pipe: 0, miner: 2, overlap: 1 } });
  change(doc, { game: gameWith([]) });
  change(doc, { plans: [plan('a', { site: { x: 1, y: 2, auto: true }, speed: 2 })] });
  expect(doc.log.read().map((e) => [e.by, e.what, e.name, e.fields.join(' ')])).toEqual([
    ['Ada', 'added', '', ''],
    ['Ada', 'added', 'B', ''],
    ['Ada', 'changed', 'A', 'at plan'],
    ['Ada', 'changed', '', 'gear overlap save'],
    ['Ada', 'removed', 'B', ''],
  ]);
});
test('work on the same thing is one line, unless someone else was there in between', () => {
  const minute = 60_000;
  const log = [entry()];
  expect(addToLog(log, entry({ at: 5000 }))).toBeNull();
  expect(addToLog(log, entry({ at: 2 * minute }))).toMatchObject({ replaces: 0, entry: { at: 2 * minute } });
  expect(addToLog(log, entry({ at: 5000, fields: ['name'] }))?.entry.fields).toEqual(['at', 'name']);
  expect(addToLog(log, entry({ at: 11 * minute }))?.replaces).toBeNull();
  expect(addToLog([...log, entry({ by: 'Ben', who: 'ben' })], entry({ at: 5000 }))?.replaces).toBeNull();
  expect(addToLog([entry({ what: 'removed' })], entry({ at: 5000 }))?.replaces).toBeNull();
});
test('undo, moving and deleting read like what they are', () => {
  const doc = new GroupDoc(new Y.Doc(), () => ada);
  doc.write({ plans: [plan('a')], ...rest });
  const site = { x: 1, y: 2, auto: true };
  change(doc, { plans: [plan('a', { site })] });
  const arranged = [plan('a', { site, pos: { motor: { x: 1, y: 1 } } })];
  change(doc, { plans: arranged });
  change(doc, { plans: [] });
  change(doc, { plans: arranged });
  expect(doc.log.read().map((e) => `${e.what} ${e.id} ${e.fields.join(' ')}`.trim())).toEqual([
    'added all',
    'changed a at',
    'removed a',
    'restored a',
  ]);
});
test('a wrong clock or a damaged line does no harm', () => {
  const ydoc = new Y.Doc();
  const doc = new GroupDoc(ydoc, () => ada);
  doc.write({ plans: [plan('a')], ...rest });
  ydoc.getArray('log').push([null, { id: 'a' }, entry({ at: Date.now() + 1e10 })]);
  for (const name of ['H', 'Hi']) change(doc, { plans: [plan('a', { name })] });
  expect(new GroupDoc(ydoc).read().plans[0].name).toBe('Hi');
  const lines = doc.log.read();
  expect(lines).toHaveLength(2);
  expect(Math.max(...lines.map((e) => e.at))).toBeLessThanOrEqual(Date.now());
});
test('it is kept for a month', () => {
  const list = new Y.Doc().getArray<LogEntry>('log');
  const log = new GroupLog(list);
  const day = 24 * 60 * 60_000;
  log.add([entry()], ada, 0);
  log.add([entry()], ada, 29 * day);
  expect(log.read(29 * day)).toHaveLength(2);
  log.add([entry()], ada, 31 * day);
  expect(log.read(31 * day).map((e) => e.at / day)).toEqual([29, 31]);
});
