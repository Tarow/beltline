// @vitest-environment node
import { expect, test, vi } from 'vitest';
import { type Gear, STORAGE_KEY, type StoredData } from '../../src/store/Store';
import { createContext } from '../../src/view/context';
import { describeConnection } from '../../src/view/connection';
import { buildHeader } from '../../src/view/navigation';
import { buildCompany } from '../../src/view/people';
import { buildPlans } from '../../src/view/plans';
import { buildGroup } from '../../src/view/dialogs/group';
import { NODES } from '../../src/data/world';
import { gameWith, goal, minerOn, nodesFor, planById, standing } from '../helpers';
import { FULL_PAUSE_MS, RETRY_MS } from '../../src/sync/Room';
import { person, roomOf, server, soon, startServer, together } from './people';

test('a friend with the link sees the plans, and both see what the other adds', async () => {
  const { ada, ben } = await together();
  expect(ben.plans).toEqual(['Smelter']);
  expect(ben.sharing.open?.name).toBe('Our server');
  ben.addPlan('Refinery');
  await soon(() => expect(ada.plans).toEqual(['Refinery', 'Smelter']));
  ada.addPlan('Foundry');
  await soon(() => expect(ben.plans).toEqual(['Foundry', 'Refinery', 'Smelter']));
});

test('two people can change different things about the same plan', async () => {
  const { ada, ben, id } = await together();
  ada.planner.openPlan(id);
  ada.planner.change({ speed: 2 });
  ben.rename(id, 'Iron works');
  ada.planner.flush();
  await soon(() =>
    [ada, ben].forEach((p) => expect(planById(p.planner, id)).toMatchObject({ name: 'Iron works', speed: 2 })),
  );
});

test('undo only takes back your own changes', async () => {
  const { ada, ben, id } = await together();
  ada.planner.openPlan(id);
  ada.planner.change({ speed: 2 });
  ada.planner.flush();
  await soon(() => expect(planById(ben.planner, id).speed).toBe(2));
  ben.rename(id, 'Iron works');
  ben.addPlan('Refinery');
  await soon(() => expect(ada.plans).toEqual(['Iron works', 'Refinery']));
  ada.planner.undo();
  ada.planner.flush();
  await soon(() => expect(planById(ben.planner, id).speed ?? 1).toBe(1));
  [ada, ben].forEach((p) => expect(p.plans).toEqual(['Iron works', 'Refinery']));
});

test('a save that one of them uploads is there for everyone, with the nodes it uses', async () => {
  const { ada, ben, id } = await together();
  const [node] = nodesFor('ironore', 1);
  const mine = standing('mine', 'Mine', { running: { groups: [], mining: [minerOn(node)], generators: [] } });
  ada.planner.setGame(gameWith([mine]));
  await soon(() => expect(ben.planner.state.game?.factories.map((f) => f.name)).toEqual(['Mine']));
  ben.planner.openPlan(id);
  expect(ben.planner.claims[node]).toMatchObject({ names: ['Mine'] });
  const { game } = ben.planner.state;
  ada.addPlan('Refinery');
  await soon(() => expect(ben.plans).toHaveLength(2));
  expect(ben.planner.state.game, 'is not read again for every change').toBe(game);
  ben.planner.setGame(null);
  await soon(() => expect(ada.planner.state.game).toBeNull());
});

test('what is changed without a connection reaches the others later, also after loading the page again', async () => {
  const { ada, ben } = await together();
  await server.close();
  await soon(() => expect(ben.sharing.open?.connection).toBe('connecting'));
  ben.addPlan('Refinery');
  ada.addPlan('Foundry');
  ben.leave();
  expect(await ben.load()).toBe('');
  expect(ben.plans).toEqual(['Refinery', 'Smelter']);
  await startServer();
  const all = ['Foundry', 'Refinery', 'Smelter'];
  await vi.waitFor(() => [ada, ben].forEach((p) => expect(p.plans).toEqual(all)), { timeout: 20_000 });
}, 30_000);

test('the plans are still there after the server starts again', async () => {
  const { ada, ben } = await together();
  const { invite } = ada.sharing.open!;
  ada.leave();
  ben.leave();
  await server.close();
  await startServer();
  const cleo = await person('Cleo');
  await cleo.join(invite);
  expect(cleo.plans).toEqual(['Smelter']);
});

test('your own plans stay apart from the shared ones', async () => {
  const { ben } = await together();
  await ben.sharing.switchTo(null);
  expect(ben.plans).toEqual([]);
  ben.addPlan('Secret base');
  const [{ id }] = ben.sharing.groups;
  await ben.sharing.switchTo(id);
  expect(ben.plans).toEqual(['Smelter']);
  await ben.sharing.switchTo(null);
  expect(ben.plans).toEqual(['Secret base']);
});

test('sharing moves your plans to the server', async () => {
  const { ada } = await together();
  const stored = JSON.parse(ada.storage.getItem(STORAGE_KEY)!) as StoredData;
  expect(stored).toMatchObject({ plans: [], game: null });
});

test('the list of plans says so when someone is cut off', async () => {
  const { ada, ben } = await together();
  ben.planner.setState({ dark: false });
  const context = () => createContext(ben.planner, ben.planner.derive());
  const list = () => buildPlans(context());
  const invites = () => buildHeader(context()).share?.label;
  expect(list()).toMatchObject({ text: expect.stringMatching(/^Everyone/) as string, isFailing: false });
  expect(invites()).toBe('Invite');
  await ada.sharing.renewInvite();
  await soon(() => expect(ben.sharing.open!.connection).toBe('refused'));
  expect(list()).toMatchObject({ text: describeConnection(ben.planner)!.text, isFailing: true });
  expect(invites()).toBeUndefined();
});

test('a new link locks out whoever only has the old one', async () => {
  const { ada, ben } = await together();
  const { invite } = ada.sharing.open!;
  await ada.sharing.renewInvite();
  await soon(() => expect(ada.sharing.open?.connection).toBe('online'));
  await soon(() => expect(ben.sharing.open?.connection).toBe('refused'));
  const cleo = await person('Cleo');
  await expect(cleo.join(invite)).rejects.toThrow('no longer works');
  expect(cleo.sharing.groups).toEqual([]);
  // The new one lets the friend in again, with what was changed in the meantime.
  ben.addPlan('Refinery');
  await ben.join(ada.sharing.open!.invite);
  await soon(() => expect(ada.plans).toEqual(['Refinery', 'Smelter']));
});

test('only whoever shared the plans can delete them, and everyone can keep a copy', async () => {
  const { ada, ben } = await together();
  await expect(ben.sharing.destroy(false)).rejects.toThrow('Only whoever shared');
  await ada.sharing.destroy(true);
  expect(ada.sharing.open).toBeNull();
  expect(ada.plans).toEqual(['Smelter']);
  await soon(() => expect(ben.sharing.open?.connection).toBe('refused'));
  ben.sharing.leave(true);
  expect(ben.plans).toEqual(['Smelter']);
  expect(ben.sharing.groups).toEqual([]);
});

test('a copy goes next to your own plans', async () => {
  const { ben } = await together();
  await ben.sharing.switchTo(null);
  ben.addPlan('Secret base');
  const gear: Gear = { belt: 5, pipe: 2, miner: 3, overlap: 1 };
  ben.planner.setGame(null, {}, gear);
  await ben.sharing.switchTo(ben.sharing.groups[0].id);
  ben.sharing.leave(true);
  expect(ben.plans).toEqual(['Secret base', 'Smelter']);
  expect(ben.planner.state.gear, 'your own settings stay').toEqual(gear);
});

test('a plan that a friend deletes while it is open can come back', async () => {
  const { ada, ben, id } = await together();
  ben.planner.openPlan(id);
  ada.addPlan('Other');
  ada.remove(id);
  await soon(() => expect(ben.plans).toEqual(['Other']));
  expect(ben.planner.state.toast?.text).toBe('Smelter was deleted by someone else.');
  ben.planner.state.toast?.action?.run();
  ben.planner.flush();
  await soon(() => expect(ada.plans).toEqual(['Other', 'Smelter']));
});

test('a setting changed where all plans are deleted does not bring a plan to everyone', async () => {
  const { ada, ben, id } = await together();
  ada.remove(id);
  await soon(() => expect(ben.plans).toEqual([]));
  ben.planner.openPage('settings');
  ben.planner.setState({ gear: { ...ben.planner.state.gear, belt: 3 } });
  ben.planner.flush();
  await soon(() => expect(ada.planner.state.gear.belt).toBe(3));
  expect(ada.plans).toEqual([]);
});

test('another tab says where the plans are once they are shared', async () => {
  const ada = await person('Ada');
  const id = ada.addPlan('Smelter');
  const tab = await ada.openTab();
  const atList = await ada.openTab();
  const atLink = await ada.openTab();
  tab.planner.openPlan(id);
  atList.planner.openPage('plans');
  atLink.planner.visit({ name: 'From a link', goals: [goal('motor', 1)] });
  await ada.share('Our server');
  for (const { planner } of [tab, atList]) {
    planner.followStore();
    expect(planner.state.toast?.text).toBe('Your plans are shared now, as Our server.');
  }
  atLink.planner.followStore();
  atLink.planner.leave();
  expect(atLink.planner.state.toast?.text, 'once the link is closed').toBe('Your plans are shared now, as Our server.');
});

test('a plan that is deleted while another tab is in the group of a friend was not shared', async () => {
  const { ben } = await together();
  const group = ben.sharing.groups[0].id;
  await ben.sharing.switchTo(null);
  const id = ben.addPlan('Private');
  const [one, two] = [await ben.openTab(), await ben.openTab()];
  await ben.sharing.switchTo(group);
  one.remove(id);
  two.planner.followStore();
  expect(two.planner.state.toast?.text).toBe('Private was deleted in another tab.');
});

test('when a group can’t be deleted, only the copy goes again', async () => {
  const { ada } = await together();
  const tab = await ada.openTab();
  await tab.sharing.switchTo(null);
  tab.addPlan('Before');
  await server.close();
  const deleting = ada.sharing.destroy(true);
  tab.planner.followStore();
  tab.addPlan('Meanwhile');
  await expect(deleting).rejects.toThrow();
  tab.planner.followStore();
  expect(tab.plans).toEqual(['Before', 'Meanwhile']);
  await startServer();
});

test('a wrong password says so, and leaves everything as it is', async () => {
  const ada = await person('Ada');
  ada.addPlan('Smelter');
  await expect(ada.share('Our server', 'guess')).rejects.toThrow('Wrong password');
  expect(ada.sharing.groups).toEqual([]);
  expect(ada.plans).toEqual(['Smelter']);
});

test('a backup file only adds to the shared plans', async () => {
  const { ada, ben } = await together();
  const file = JSON.stringify({ plans: [{ id: 'x', name: 'Old', goals: [{ id: 'motor', text: '5' }] }] });
  await ben.planner.library.openFile(new File([file], 'plans.json'));
  await soon(() => expect(ada.plans).toEqual(['Old', 'Smelter']));
});

test('undo leaves the recipes alone that someone else unlocked', async () => {
  const { ada, ben, id } = await together();
  const unlock = (name: string) => {
    ben.planner.change({ owned: { ...ben.planner.state.owned, [name]: 1 } });
    ben.planner.flush();
    return soon(() => expect(ada.planner.state.owned).toHaveProperty(name));
  };
  ada.planner.openPlan(id);
  ada.planner.change({ speed: 2 });
  ada.planner.flush();
  await unlock('Cast Screws');
  ada.planner.undo();
  ada.planner.flush();
  await soon(() => expect(planById(ben.planner, id).speed ?? 1).toBe(1));
  expect(ada.planner.store.load().owned).toEqual({ 'Cast Screws': 1 });

  const undoImport = ada.planner.setGame(gameWith([]), { 'Cast Screws': 1, 'Steel Screws': 1 });
  await soon(() => expect(ben.planner.state.owned).toHaveProperty('Steel Screws'));
  await unlock('Iron Wire');
  undoImport();
  expect(ada.planner.store.load().owned).toEqual({ 'Cast Screws': 1, 'Iron Wire': 1 });
});

test('undo still works after a look at the list when a friend made room for nearer nodes', async () => {
  const { ada, ben, id } = await together();
  const { x, y } = NODES[nodesFor('copperore', 1)[0]];
  const site = { x, y, auto: true };
  ada.planner.openPlan(id);
  const first = ben.addPlan('First');
  ben.planner.change({ goals: [goal('cable', 3000)], site });
  ben.planner.derive();
  ben.planner.flush();
  await soon(() => expect(planById(ada.planner, first)?.site).toBeTruthy());
  ada.planner.change({ site, goals: [goal('cable', 100)] });
  ada.planner.derive();
  ada.planner.flush();
  const { nodes } = ada.planner.state;
  ben.remove(first);
  await soon(() => expect(ada.plans).toEqual(['Smelter']));
  ada.planner.derive();
  expect(ada.planner.state.nodes).not.toEqual(nodes);
  ada.planner.openPage('plans');
  ada.planner.openPlan(id);
  expect(ada.planner.canUndo).toBe(true);
});

test('a backup file keeps the plans it had when they are shared, and the dialog says that it stops there', async () => {
  const ada = await person('Ada');
  ada.planner.setState({ dark: false });
  ada.addPlan('Smelter');
  const { backup } = ada.planner;
  const { text } = backup as unknown as { text: (readFile: () => Promise<string>) => Promise<string | null> };
  const file = (await text(() => Promise.resolve('')))!;
  expect(file).toContain('Smelter');
  ada.planner.group!.ask();
  expect(buildGroup(createContext(ada.planner, ada.planner.derive()))?.share?.backupNote).toBe('');
  backup.state = { is: 'on', name: 'my.json' };
  expect(buildGroup(createContext(ada.planner, ada.planner.derive()))?.share?.backupNote).toContain(
    'leaves out shared plans',
  );
  await ada.share('Our server');
  expect(await text(() => Promise.resolve(file))).toBeNull();
});

test('a group only grows as large as the server allows, and what no longer fits can be kept', async () => {
  await server.close();
  await startServer(undefined, 30_000);
  const { ada, ben } = await together();
  for (let i = 0; i < 40; i++) ben.addPlan('Refinery');
  await soon(() => expect(ada.plans).toHaveLength(41));
  for (let i = 0; i < 40; i++) ben.addPlan(`${i} ${'x'.repeat(50)}`.slice(0, 60));
  await soon(() => expect(ben.sharing.open?.connection).toBe('full'));
  expect(ada.sharing.open?.connection).toBe('online');
  expect(ada.plans.length).toBeLessThan(81);
  ben.sharing.leave(true);
  expect(ben.plans).toHaveLength(81);
});

test('a backup file goes back to your own plans, and not to a group', async () => {
  const { ada, ben } = await together();
  const plans = [{ id: 'own', name: 'Private', goals: [{ id: 'wire', text: '1' }] }];
  const { restore } = ben.planner.backup as unknown as { restore: (file: File) => Promise<boolean | null> };
  expect(await restore(new File([JSON.stringify({ plans })], 'my.json'))).toBe(true);
  expect(ben.sharing.open).toBeNull();
  expect(ben.plans).toEqual(['Private']);
  expect(ada.plans).toEqual(['Smelter']);
});

test('a copy of shared plans goes into the backup file right away', async () => {
  const { ada } = await together();
  const update = vi.spyOn(ada.planner.backup, 'update');
  ada.sharing.leave(true);
  expect(update).toHaveBeenCalled();
});

test('a group that got too large goes on once it fits again', async () => {
  await server.close();
  await startServer(undefined, 30_000);
  const { ada, ben } = await together();
  await soon(() => expect(ada.sharing.people).toHaveLength(1));
  // Their view of him is far ahead of a new connection.
  for (let i = 0; i < 60; i++) roomOf(ben).people.sendAgain();
  const undo = ben.planner.setGame(
    gameWith([standing('a', 'A')], { tracks: [Array.from({ length: 20_000 }, (_, i) => i)] }),
  );
  await soon(() => expect(ben.sharing.open?.connection).toBe('full'));
  undo();
  ben.addPlan('Refinery');
  await vi.waitFor(() => expect(ada.plans).toEqual(['Refinery', 'Smelter']), { timeout: 9000 });
  expect(ben.sharing.open?.connection).toBe('online');
  ben.planner.openPlan(ben.planner.store.load().plans[0].id, 'wire');
  await soon(() => expect(ada.sharing.people, 'they still see each other').toMatchObject([{ part: 'wire' }]));
}, 15_000);

test('a new link ends the wait for room, so it does not break the new connection', async () => {
  await server.close();
  await startServer(undefined, 30_000);
  const { ada } = await together();
  const tracks = [Array.from({ length: 20_000 }, (_, i) => i)];
  const undo = ada.planner.setGame(gameWith([standing('a', 'A')], { tracks }));
  await soon(() => expect(ada.sharing.open?.connection).toBe('full'));
  undo();
  const reconnect = vi.spyOn(roomOf(ada), 'reconnect');
  roomOf(ada).reconnect();
  await soon(() => expect(ada.sharing.open?.connection).toBe('online'));
  await new Promise((resolve) => setTimeout(resolve, RETRY_MS + 500));
  expect(reconnect).toHaveBeenCalledTimes(1);
}, 15_000);

test('whoever did not fit goes on after someone else has made room', async () => {
  const wait = setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms?: number) =>
    wait(run, ms === FULL_PAUSE_MS ? 500 : ms)) as typeof setTimeout);
  await server.close();
  await startServer(undefined, 45_000);
  const { ada, ben } = await together();
  const large = (length: number) => gameWith([standing('a', 'A')], { tracks: [Array.from({ length }, (_, i) => i)] });
  ada.planner.setGame(large(6000));
  await soon(() => expect(ben.planner.state.game).not.toBeNull());
  for (let i = 0; i < 60; i++) ben.addPlan(`Plan ${i}`);
  await soon(() => expect(ben.sharing.open?.connection).toBe('full'));
  ada.planner.setGame(null);
  ada.addPlan('Refinery');
  await vi.waitFor(() => expect(ben.plans).toContain('Refinery'), { timeout: 9000 });
  await soon(() => expect(ada.plans).toHaveLength(62));
}, 15_000);

test('at the list of plans, "Invite" is enough as long as nobody else is there', async () => {
  const ada = await person('Ada');
  const id = ada.addPlan('Smelter');
  await ada.share('Our server');
  ada.planner.setState({ dark: false });
  const hasButton = () => buildCompany(createContext(ada.planner, ada.planner.derive()))!.hasButton;
  ada.planner.openPage('plans');
  expect(hasButton()).toBe(false);
  ada.planner.openPlan(id);
  expect(hasButton()).toBe(true);
  ada.planner.openPage('plans');
  const ben = await person('Ben');
  await ben.join(ada.sharing.open!.invite);
  await soon(() => expect(hasButton()).toBe(true));
});
