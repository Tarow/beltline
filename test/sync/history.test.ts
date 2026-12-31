// @vitest-environment node
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { STORE_DELAY_MS } from '../../server/createServer';
import { GroupDatabase } from '../../server/GroupDatabase';
import { formatDay } from '../../src/core/format';
import { buildHistory, describeEntry } from '../../src/view/dialogs/history';
import { ALL } from '../../src/store/content';
import type { LogEntry } from '../../src/store/log';
import { gameWith } from '../helpers';
import { createContext } from '../../src/view/context';
import { soon, together } from './people';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

test('the server keeps how the plans were before each hour of work, and fewer of the older ones', () => {
  const database = new GroupDatabase(mkdtempSync(join(tmpdir(), 'groups-')));
  const { id, owner } = database.create();
  const start = 1000 * DAY;
  const store = (at: number) => database.store(id, new Uint8Array([at / HOUR]), start + at);
  [0, HOUR / 2, HOUR, 5 * HOUR].forEach(store);
  expect(database.versions(id).map((v) => (v - start) / HOUR)).toEqual([1, 0.5]);
  expect([...database.version(id, start + HOUR)!]).toEqual([1]);
  expect(database.version(id, start)).toBeNull();
  // Of the first day only the last one is left, once two days are over.
  store(4 * DAY);
  store(4 * DAY + HOUR);
  expect(database.versions(id).map((v) => (v - start) / HOUR)).toEqual([4 * 24, 5]);
  // What was there before a long break can still be brought back days after it.
  store(60 * DAY);
  store(65 * DAY);
  expect(database.versions(id).map((v) => (v - start) / DAY)).toEqual([60, 4 + 1 / 24]);
  store(80 * DAY);
  database.remove(id, owner);
  expect(database.versions(id)).toEqual([]);
  database.close();
});

test('an earlier day can be compared, brought back and undone', async () => {
  // An hour later has to be the same day.
  const now = new Date().setHours(12, 0, 0, 0);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const { ada, ben, id } = await together();
  ada.sharing.setMe('Ada');
  await new Promise((resolve) => setTimeout(resolve, STORE_DELAY_MS + 300));
  // The server only looks at the hour, and this is the next one.
  vi.spyOn(Date, 'now').mockImplementation(() => now + HOUR);
  ben.planner.flush();
  ben.planner.write({ ...ben.planner.store.load(), game: gameWith([]) });
  ben.addPlan('Later');
  ben.remove(id);
  await soon(() => expect(ada.plans).toEqual(['Later']));
  const history = ada.planner.history!;
  await vi.waitFor(
    async () => {
      await history.open();
      expect(ada.planner.state.history.versions).toHaveLength(1);
    },
    { timeout: 8000, interval: 200 },
  );
  await history.look(ada.planner.state.history.picked!);
  ada.planner.setState({ dark: false });
  const { earlier } = buildHistory(createContext(ada.planner, ada.planner.derive()))!;
  expect(earlier!.lead).toBe('There was 1 plan. This would change:');
  expect(earlier!.rows.map((r) => [r.name, r.text])).toEqual([
    ['Later', 'Would be gone'],
    ['Smelter', 'Would come back'],
  ]);
  expect(ben.plans).toEqual(['Later']);
  ben.planner.openPage('plans');
  history.restore();
  await soon(() => expect(ben.plans).toEqual(['Smelter']));
  expect(ben.planner.store.load().game, 'the save stays').toEqual(gameWith([]));
  expect(describeEntry(ben.sharing.log.at(-1)!)).toMatch(/^brought back how the plans were: today, /);
  await soon(() => expect(ben.planner.state.toast?.text).toMatch(/^Ada brought back how the plans were/));
  ben.addPlan('Just now');
  await soon(() => expect(ada.plans).toEqual(['Just now', 'Smelter']));
  ada.planner.state.toast!.action!.run();
  await soon(() => expect(ben.plans, 'without what was done since').toEqual(['Just now', 'Later']));
}, 20_000);

test('an answer about another day than the one picked is dropped', async () => {
  const { ada } = await together();
  const history = ada.planner.history!;
  const { plans, game } = ada.planner.store.load();
  let answer = () => {};
  vi.spyOn(ada.sharing, 'contentAt').mockReturnValue(
    new Promise((resolve) => (answer = () => resolve({ plans, game, owned: {}, gear: ada.planner.state.gear }))),
  );
  ada.planner.openDialog('history');
  const looking = history.look(2000);
  history.pick(1000);
  answer();
  await looking;
  expect(ada.planner.state.history).toMatchObject({ picked: 1000, earlier: null, isBusy: false });
});

test('only members can see how it was', async () => {
  const { ada } = await together();
  const { invite } = ada.sharing.open!;
  const [, id] = /join=([\w-]+)/.exec(invite)!;
  const answer = await fetch(`${invite.split('#')[0]}api/groups/${id}/versions`);
  expect(answer.status).toBe(403);
});

test('what everyone did, in words', () => {
  const entry = (patch: Partial<LogEntry>): LogEntry => ({
    at: 0,
    by: 'Ada',
    who: 'ada',
    id: 'a',
    name: 'Smelter',
    what: 'changed',
    fields: [],
    ...patch,
  });
  const cases: [Partial<LogEntry>, string][] = [
    [{ what: 'added' }, 'started Smelter'],
    [{ what: 'removed' }, 'deleted Smelter'],
    [{ what: 'restored' }, 'brought Smelter back'],
    [{ fields: ['at'] }, 'moved Smelter'],
    [{ fields: ['name', 'plan'] }, 'changed the name and the recipes of Smelter'],
    [{ fields: ['goals', 'miner', 'speed'] }, 'changed the products, the miners and the speed of Smelter'],
    [{ fields: ['have'] }, 'changed the raw materials of Smelter'],
    [{ fields: ['somethingNew'] }, 'changed Smelter'],
    [{ id: ALL, what: 'added' }, 'shared these plans'],
    [{ id: ALL, fields: ['save'] }, 'uploaded a save'],
    [{ id: ALL, fields: ['noSave'] }, 'removed the save'],
    [{ id: ALL, fields: ['gear', 'recipes'] }, 'changed the best miner, belt and pipe and the unlocked recipes'],
  ];
  cases.forEach(([patch, text]) => expect(describeEntry(entry(patch))).toBe(text));
  const noon = new Date(2026, 5, 10, 12).getTime();
  expect([noon, noon - DAY, noon - 2 * DAY].map((at) => formatDay(at, noon))).toEqual([
    'Today',
    'Yesterday',
    'Monday 8 June',
  ]);
});
