// @vitest-environment node
import { expect, test, vi } from 'vitest';
import type { Gear } from '../../src/store/gear';
import { worldKey } from '../../src/store/WorldIndex';
import { createContext } from '../../src/view/context';
import { describeConnection } from '../../src/view/connection';
import { buildHeader } from '../../src/view/navigation';
import { buildCompany } from '../../src/view/people';
import { buildPlans } from '../../src/view/plans';
import { buildSwitcher, buildWorlds } from '../../src/view/worlds';
import { writeBackup } from '../../src/store/backup';
import { buildGroup } from '../../src/view/dialogs/group';
import { NODES } from '../../src/data/world';
import { goal, planById } from '../helpers';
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
  const { ada, ben } = await together();
  ben.planner.worlds.create('Solo');
  expect(ben.plans).toEqual([]);
  ben.addPlan('Secret base');
  await ben.openShared();
  expect(ben.plans).toEqual(['Smelter']);
  await ben.planner.worlds.switchTo(ben.planner.worlds.list.find((w) => !w.shared)!.id);
  expect(ben.plans).toEqual(['Secret base']);
  expect(ada.plans).toEqual(['Smelter']);
});

test('sharing moves only the open world to the server, and nothing on screen changes', async () => {
  const ada = await person('Ada');
  ada.addPlan('Secret base');
  const solo = ada.planner.worlds.open;
  ada.planner.worlds.create('With friends');
  const id = ada.addPlan('Smelter');
  ada.planner.openPlan(id);
  ada.planner.change({ speed: 2 });
  const { id: world } = ada.planner.worlds.open;
  await ada.share('Our server');
  expect(ada.planner.state).toMatchObject({ page: null, planId: id, speed: 2 });
  expect(ada.planner.canUndo).toBe(true);
  expect(ada.storage.getItem(worldKey(world))).toBeNull();
  expect(ada.planner.worlds.list.map((w) => [w.id, w.name, !!w.shared])).toEqual([
    [solo.id, 'My world', false],
    [world, 'Our server', true],
  ]);
  expect(ada.planner.worlds.address).toBe(ada.sharing.open!.id);
  const ben = await person('Ben');
  await ben.join(ada.sharing.open!.invite);
  expect(ben.plans).toEqual(['Smelter']);
  expect(ben.planner.worlds.address, 'the same address for both').toBe(ada.planner.worlds.address);
  await ada.planner.worlds.switchTo(solo.id);
  expect(ada.plans).toEqual(['Secret base']);
});

test('a world that is shared while another one is opened arrives as well', async () => {
  const ada = await person('Ada');
  ada.addPlan('Smelter');
  const { id } = ada.planner.worlds.open;
  const sharing = ada.share('Our server');
  ada.planner.worlds.create('Solo');
  ada.addPlan('Secret base');
  await sharing;
  expect(ada.plans).toEqual(['Secret base']);
  expect(ada.sharing.open).toBeNull();
  await ada.planner.worlds.switchTo(id);
  expect(ada.plans).toEqual(['Smelter']);
  expect(ada.sharing.open?.isOwner).toBe(true);
});

test('the list of plans says so when someone is cut off', async () => {
  const { ada, ben } = await together();
  ben.planner.setState({ dark: false });
  const context = () => createContext(ben.planner, ben.planner.derive());
  const list = () => buildPlans(context());
  const invites = () => buildHeader(context()).share?.label;
  expect(list()).toMatchObject({ text: '', isFailing: false });
  expect(invites()).toBe('Invite');
  await ada.sharing.renewInvite();
  await soon(() => expect(ben.sharing.open!.connection).toBe('refused'));
  expect(list()).toMatchObject({ text: describeConnection(ben.planner)!.text, isFailing: true });
  expect(invites()).toBeUndefined();
});

test('a world can be shared from the settings and the dropdown too', async () => {
  const ada = await person('Ada');
  const { planner } = ada;
  planner.openPage('settings');
  const inSettings = () => buildWorlds(planner).rows.map((w) => w.more?.map((c) => c.name) ?? []);
  const inDropdown = () => buildSwitcher(planner)?.choices.map((c) => c.name);
  expect(inSettings(), 'also before anything was done in it').toEqual([['Share world']]);
  ada.addPlan('Smelter');
  planner.worlds.create('Solo');
  expect(inSettings(), 'only the open one').toEqual([
    ['Rename', 'Delete'],
    ['Share world', 'Rename', 'Delete'],
  ]);
  expect(inDropdown()).toEqual(['My world', 'Solo', 'Share world', 'New world', 'Join with a link']);
  await ada.share('With friends');
  expect(inSettings()[1]).toEqual(['Invite', 'Rename', 'Leave']);
  expect(inDropdown()).toContain('Invite');
  buildSwitcher(planner)!
    .choices.find((c) => c.name === 'Invite')!
    .run();
  expect(planner.state.dialog).toBe('sharing');
});

test('a new link locks out whoever only has the old one', async () => {
  const { ada, ben } = await together();
  const { invite } = ada.sharing.open!;
  await ada.sharing.renewInvite();
  await soon(() => expect(ada.sharing.open?.connection).toBe('online'));
  await soon(() => expect(ben.sharing.open?.connection).toBe('refused'));
  const cleo = await person('Cleo');
  await expect(cleo.join(invite)).rejects.toThrow('no longer works');
  expect(cleo.shared).toEqual([]);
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
  expect(ben.shared).toEqual([]);
});

test('a copy becomes a world of its own, next to the others', async () => {
  const { ada, ben } = await together();
  const unlocked = { 'Iron Wire': 1 as const };
  ada.planner.takeSettings(unlocked, ada.planner.state.gear);
  await soon(() => expect(ben.planner.state.owned).toEqual(unlocked));
  ben.planner.worlds.create('Solo');
  ben.addPlan('Secret base');
  const gear: Gear = { belt: 5, pipe: 2, miner: 3 };
  ben.planner.takeSettings({}, gear);
  await ben.openShared();
  ben.sharing.leave(true);
  expect(ben.planner.worlds.open).toMatchObject({ name: 'Our server 2', shared: null });
  expect(ben.plans).toEqual(['Smelter']);
  expect(ben.planner.state.owned).toEqual(unlocked);
  await ben.planner.worlds.switchTo(ben.planner.worlds.list.find((w) => w.name === 'Solo')!.id);
  expect(ben.plans).toEqual(['Secret base']);
  expect(ben.planner.state).toMatchObject({ gear, owned: {} });
});

test('a plan that a friend deletes while it is open can come back', async () => {
  const { ada, ben, id } = await together();
  ben.planner.openPlan(id);
  ada.addPlan('Other');
  ada.remove(id);
  await soon(() => expect(ben.plans).toEqual(['Other']));
  expect(ben.planner.state.toast?.text).toBe('Smelter was deleted on another device.');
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

test('another tab goes along when its world is shared', async () => {
  const ada = await person('Ada');
  const id = ada.addPlan('Smelter');
  const tab = await ada.openTab();
  const atLink = await ada.openTab();
  tab.planner.openPlan(id);
  atLink.planner.visit({ name: 'From a link', goals: [goal('motor', 1)] });
  await ada.share('Our server');
  tab.planner.change({ speed: 2 });
  for (const { planner } of [tab, atLink]) planner.worlds.follow();
  await soon(() => [tab, atLink].forEach((t) => expect(t.sharing.open?.name).toBe('Our server')));
  expect(tab.planner.state).toMatchObject({ page: null, planId: id, speed: 2 });
  await soon(() => expect(planById(ada.planner, id).speed, 'what was changed before it knew').toBe(2));
  expect(atLink.planner.state.title).toBe('From a link');
  atLink.planner.leave();
  expect(atLink.planner.state.title).toBe('Smelter');
  expect(ada.storage.getItem(worldKey(ada.planner.worlds.open.id))).toBeNull();
});

test('a plan deleted in another tab says so, whatever world that tab opens next', async () => {
  const { ben } = await together();
  ben.planner.worlds.create('Solo');
  const id = ben.addPlan('Private');
  const [one, two] = [await ben.openTab(), await ben.openTab()];
  await ben.openShared();
  one.remove(id);
  two.planner.followStore();
  expect(two.planner.state.toast?.text).toBe('Private was deleted in another tab.');
});

test('when a shared world can’t be deleted, the copy of it goes again', async () => {
  const { ada } = await together();
  await server.close();
  await expect(ada.sharing.destroy(true)).rejects.toThrow();
  expect(ada.planner.worlds.list).toHaveLength(1);
  expect(ada.sharing.open?.name).toBe('Our server');
  await startServer();
});

test('a wrong password says so, and leaves everything as it is', async () => {
  const ada = await person('Ada');
  ada.addPlan('Smelter');
  await expect(ada.share('Our server', 'guess')).rejects.toThrow('Wrong password');
  expect(ada.shared).toEqual([]);
  expect(ada.plans).toEqual(['Smelter']);
});

test('a backup never ends up in a shared world', async () => {
  const { ada, ben } = await together();
  const before = new File([writeBackup(ada.planner.worlds.forBackup)], 'plans.json');
  const own = {
    id: ada.planner.worlds.open.id,
    name: 'Old',
    plans: [{ id: 'x', name: 'Old', goals: [goal('motor', 5)] }],
  };
  await ada.planner.library.openFile(new File([JSON.stringify({ worlds: [own] })], 'plans.json'));
  await ada.planner.library.openFile(before);
  await ada.planner.library.openFile(before);
  expect(ada.planner.worlds.list.map((w) => [w.name, !!w.shared])).toEqual([
    ['Our server', true],
    ['Old', false],
    ['Our server 2', false],
  ]);
  expect(ada.plans).toEqual(['Smelter']);
  expect(ben.plans).toEqual(['Smelter']);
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

  const undoImport = ada.planner.takeSettings({ 'Cast Screws': 1, 'Steel Screws': 1 }, ada.planner.state.gear);
  await soon(() => expect(ben.planner.state.owned).toHaveProperty('Steel Screws'));
  await unlock('Iron Wire');
  undoImport();
  expect(ada.planner.store.load().owned).toEqual({ 'Cast Screws': 1, 'Iron Wire': 1 });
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
    'leaves out shared worlds',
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

test('the file of a browser that lost everything comes back next to a shared world', async () => {
  const { ada, ben } = await together();
  const worlds = [{ id: 'own', name: 'Solo', plans: [{ id: 'own', name: 'Private', goals: [goal('wire', 1)] }] }];
  const { restore } = ben.planner.backup as unknown as { restore: (file: File) => Promise<boolean | null> };
  expect(await restore(new File([JSON.stringify({ worlds })], 'my.json'))).toBe(true);
  expect(ben.planner.worlds.list.map((w) => w.name)).toEqual(['Our server', 'Solo']);
  expect(ada.plans).toEqual(['Smelter']);
});

test('a copy of shared plans goes into the backup file right away', async () => {
  const { ada } = await together();
  const update = vi.spyOn(ada.planner.backup, 'update');
  ada.sharing.leave(true);
  expect(update).toHaveBeenCalled();
});

/** Adds plans that take a lot of room. Returns how to take them away again. */
function addMany({ planner }: Awaited<ReturnType<typeof person>>, count: number) {
  const data = planner.store.load();
  const [plan] = data.plans;
  const nodes = NODES.slice(0, 63).map((n) => n.index);
  const many = Array.from({ length: count }, (_, i) => ({ ...plan, id: `many${i}`, site: { x: 0, y: 0 }, nodes }));
  planner.write({ ...data, plans: [...data.plans, ...many] });
  return () => {
    const now = planner.store.load();
    planner.write({ ...now, plans: now.plans.filter((p) => !p.id.startsWith('many')) });
  };
}

test('a group that got too large goes on once it fits again', async () => {
  await server.close();
  await startServer(undefined, 30_000);
  const { ada, ben } = await together();
  await soon(() => expect(ada.sharing.people).toHaveLength(1));
  // Their view of him is far ahead of a new connection.
  for (let i = 0; i < 60; i++) roomOf(ben).people.sendAgain();
  const undo = addMany(ben, 25);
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
  const undo = addMany(ada, 25);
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
  const removeMany = addMany(ada, 10);
  await soon(() => expect(ben.plans).toHaveLength(11));
  for (let i = 0; i < 60; i++) ben.addPlan(`Plan ${i}`);
  await soon(() => expect(ben.sharing.open?.connection).toBe('full'));
  removeMany();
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
