import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ALTERNATES } from '../../src/core/catalog';
import { BackupFile, type HandleStore } from '../../src/planner/BackupFile';
import { Planner } from '../../src/planner/Planner';
import type { GroupContent } from '../../src/store/shared';
import { gameWith, goal, MemoryStorage, newPlanner, standing } from '../helpers';

/** A file on disk, and what the browser says about writing to it. */
const fakeFile = (content: string, permission: PermissionState = 'granted') => {
  const file = { content, permission };
  const handle = {
    name: 'my.json',
    getFile: () => Promise.resolve(new File([file.content], 'my.json')),
    queryPermission: () => Promise.resolve(file.permission),
    requestPermission: () => Promise.resolve('granted' as PermissionState),
    createWritable: () =>
      Promise.resolve({
        write: (text: string) => Promise.resolve(void (file.content = text)),
        close: () => Promise.resolve(),
      }),
  };
  let known: Awaited<ReturnType<HandleStore['get']>> = { handle, isHeld: false };
  const handles: HandleStore = {
    get: () => Promise.resolve(known),
    set: (next) => Promise.resolve(void (known = next ?? undefined)),
  };
  return { file, handle, handles };
};
const restored: string[] = [];
const backupFor = (handles: HandleStore, isSound: boolean) =>
  new BackupFile(
    () => 'new',
    () => {},
    isSound,
    async (file) => {
      const text = await file.text();
      if (text === 'damaged') return false;
      restored.push(text);
      return true;
    },
    handles,
  );
const pickFile = (pick: () => Promise<unknown>) => Object.assign(window, { showSaveFilePicker: pick });

beforeEach(() => {
  vi.useFakeTimers();
  restored.length = 0;
  pickFile(() => Promise.reject(new Error('Closed')));
});
afterEach(() => {
  vi.useRealTimers();
  location.hash = '';
  delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
});

test('goes on with the file from last time', async () => {
  const { file, handles } = fakeFile('old');
  const backup = backupFor(handles, true);
  await backup.resume();
  await vi.runAllTimersAsync();
  expect(backup.state).toEqual({ is: 'on', name: 'my.json' });
  expect(file.content).toBe('new');
});

test('never writes over a good file when the browser has lost everything, and offers to bring it back', async () => {
  const { file, handles } = fakeFile('old');
  const backup = backupFor(handles, false);
  await backup.resume();
  backup.update();
  await vi.runAllTimersAsync();
  expect(file.content).toBe('old');
  expect(backup.trouble!.label).toBe('Restore it');
  await backup.start();
  expect(restored).toEqual(['old']);
  expect(backup.state.is).toBe('on');
  await vi.runAllTimersAsync();
  expect(file.content, 'goes on with what is here now').toBe('new');
});

test('still offers it after the page was loaded again with something new in the browser', async () => {
  const { file, handles } = fakeFile('old');
  await backupFor(handles, false).resume();
  const backup = backupFor(handles, true);
  await backup.resume();
  await vi.runAllTimersAsync();
  expect(backup.state.is).toBe('held');
  expect(file.content).toBe('old');
  await backup.start();
  const later = backupFor(handles, true);
  await later.resume();
  expect(later.state.is).toBe('on');
});

test('leaves a file alone that cannot be read, until another one is chosen', async () => {
  const { file, handles } = fakeFile('damaged');
  const backup = backupFor(handles, false);
  await backup.resume();
  await backup.start();
  backup.update();
  await vi.runAllTimersAsync();
  expect(backup.trouble!.label).toBe('Choose another file');
  await backup.start();
  expect(backup.state.is, 'closed without choosing one').toBe('unreadable');
  const other = fakeFile('');
  pickFile(() => Promise.resolve(other.handle));
  await backup.start();
  expect(backup.state.is).toBe('on');
  expect([file.content, other.file.content]).toEqual(['damaged', 'new']);
});

test('asks for a click if the browser wants one', async () => {
  const { file, handles } = fakeFile('old', 'prompt');
  const backup = backupFor(handles, true);
  await backup.resume();
  backup.update();
  await vi.runAllTimersAsync();
  expect(backup.trouble!.label).toBe('Continue');
  expect(file.content).toBe('old');
  await backup.start();
  expect(file.content).toBe('new');
});

test('says whether a file could be restored', async () => {
  const planner = newPlanner();
  const plans = [{ id: 'a', name: 'Kept', goals: [goal('wire', 1)] }];
  expect(await planner.library.restoreFile(new File(['{'], 'my.json'))).toBe(false);
  expect(await planner.library.restoreFile(new File([JSON.stringify({ plans })], 'my.json'))).toBe(true);
  expect(planner.state.plans.map((p) => p.name)).toEqual(['Kept']);
});

test('brings back what was unlocked and set from a file that only holds a save', async () => {
  const planner = newPlanner({}, new MemoryStorage());
  const [{ name }] = ALTERNATES;
  const gear = { belt: 3, pipe: 1, miner: 3, overlap: 0 };
  const file = { plans: [], game: gameWith([standing('a', 'A')]), owned: { [name]: 1 }, gear };
  expect(await planner.library.restoreFile(new File([JSON.stringify(file)], 'my.json'))).toBe(true);
  expect(planner.state).toMatchObject({ owned: { [name]: 1 }, gear });
});

test('keeps the last plans in the file once all of them are shared', async () => {
  const { file, handles } = fakeFile('old');
  const backup = new BackupFile(
    () => null,
    () => {},
    true,
    () => Promise.resolve(true),
    handles,
  );
  await backup.resume();
  await vi.runAllTimersAsync();
  expect(backup.state.is).toBe('on');
  expect(file.content).toBe('old');
});

test('a browser without plans does not look like one that lost them once the backup starts', async () => {
  const storage = new MemoryStorage();
  const planner = newPlanner({}, storage);
  const { file, handle } = fakeFile('');
  pickFile(() => Promise.resolve(handle));
  planner.openPage('settings');
  await planner.startBackup();
  expect(JSON.parse(file.content)).toMatchObject({ plans: [] });
  expect(newPlanner({}, storage).store.isSound).toBe(true);
});

test('does nothing yet when a file cannot be brought back right now', async () => {
  const { file, handles } = fakeFile('old');
  const backup = new BackupFile(
    () => 'new',
    () => {},
    false,
    () => Promise.resolve(null),
    handles,
  );
  await backup.resume();
  await backup.start();
  backup.update();
  await vi.runAllTimersAsync();
  expect(backup.state.is).toBe('held');
  expect(file.content).toBe('old');
});

test('what comes back from a held file includes what was unlocked, also next to new plans', async () => {
  const { file, handles } = fakeFile(
    JSON.stringify({
      plans: [{ id: 'a', name: 'Kept', goals: [goal('wire', 1)] }],
      owned: { 'Iron Wire': 1 },
      gear: { belt: 5, pipe: 2, miner: 3, overlap: 0 },
    }),
  );
  const planner = newPlanner({}, new MemoryStorage());
  Object.assign(planner.backup, { handles });
  await planner.backup.resume();
  planner.library.start('motor');
  planner.change({ owned: { 'Cast Screws': 1 } });
  await planner.backup.start();
  await vi.runAllTimersAsync();
  expect(planner.backup.state.is).toBe('on');
  const written = JSON.parse(file.content) as { plans: unknown[] };
  expect(written.plans).toHaveLength(2);
  expect(written).toMatchObject({ owned: { 'Iron Wire': 1, 'Cast Screws': 1 }, gear: { belt: 5, pipe: 2, miner: 3 } });
});

const precious = () => fakeFile(JSON.stringify({ plans: [{ id: 'a', name: 'Precious', goals: [goal('wire', 1)] }] }));
/** Starts the app the way a page does. */
const openPage = async (storage: MemoryStorage, handles: HandleStore) => {
  const planner = new Planner(() => {}, storage);
  Object.assign(planner.backup, { handles });
  planner.rootRef(document.createElement('div'));
  await vi.advanceTimersByTimeAsync(5000);
  return planner;
};

test.each(['', '#/plans', '#/settings'])(
  'a browser that lost everything keeps the file when opened at "%s"',
  async (hash) => {
    location.hash = hash;
    const { file, handles } = precious();
    const planner = await openPage(new MemoryStorage(), handles);
    expect(planner.backup.state.is).toBe('held');
    expect(file.content).toContain('Precious');
    planner.rootRef(null);
  },
);

test('once all plans are shared, the last ones stay in the file', async () => {
  const storage = new MemoryStorage();
  storage.setItem('beltline', JSON.stringify({ plans: [], game: null }));
  const { file, handles } = precious();
  const planner = await openPage(storage, handles);
  await planner.router.visit({ at: 'settings' });
  await planner.router.visit({ at: 'plans', group: null });
  await vi.advanceTimersByTimeAsync(5000);
  expect(file.content).toContain('Precious');
  planner.library.start('motor');
  await vi.advanceTimersByTimeAsync(5000);
  expect(file.content, 'a plan of your own is backed up again').not.toContain('Precious');
  planner.rootRef(null);
});

test('what is unlocked is backed up before there is a plan', async () => {
  const { file, handle, handles } = fakeFile('');
  const planner = newPlanner({}, new MemoryStorage());
  Object.assign(planner.backup, { handles });
  pickFile(() => Promise.resolve(handle));
  await planner.startBackup();
  planner.change({ owned: { 'Iron Wire': 1 } });
  planner.flush();
  await vi.advanceTimersByTimeAsync(5000);
  expect(JSON.parse(file.content)).toMatchObject({ owned: { 'Iron Wire': 1 } });
});

test('a backup that starts when all plans are shared goes on working', async () => {
  const storage = new MemoryStorage();
  storage.setItem('beltline', JSON.stringify({ plans: [], game: null }));
  const { file, handle, handles } = fakeFile('');
  const planner = newPlanner({}, storage);
  Object.assign(planner.backup, { handles });
  pickFile(() => Promise.resolve(handle));
  let group: GroupContent = {
    plans: [{ ...planner.state.plans[0], id: 'g', name: 'Shared' }],
    game: null,
    owned: {},
    gear: planner.state.gear,
  };
  planner.openGroup({ read: () => group, write: (data) => void (group = data) });
  await planner.startBackup();
  planner.setAmount(0, 9);
  planner.flush();
  await vi.advanceTimersByTimeAsync(5000);
  expect(planner.backup.state.is).toBe('on');
  expect(file.content).not.toContain('Shared');
});

test('a save in the file is kept as well once there is nothing of your own', async () => {
  const storage = new MemoryStorage();
  storage.setItem('beltline', JSON.stringify({ plans: [], game: null }));
  const old = JSON.stringify({ plans: [], game: gameWith([standing('a', 'A')]) });
  const { file, handles } = fakeFile(old);
  const planner = await openPage(storage, handles);
  expect(file.content).toBe(old);
  planner.rootRef(null);
});
