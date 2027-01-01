import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';
import { createServer } from '../../server/createServer';
import { Planner } from '../../src/planner/Planner';
import type { Room } from '../../src/sync/Room';
import { SyncSharing } from '../../src/sync/SyncSharing';
import { MemoryStorage } from '../helpers';

export const PASSWORD = 'correct horse';

/** The connection of the open group, to look behind what the app shows. */
export const roomOf = ({ sharing }: Person) => (sharing as unknown as { room: Room }).room;

/** Someone with their own browser. */
export class Person {
  planner!: Planner;
  sharing!: SyncSharing;

  constructor(
    readonly name: string,
    readonly storage = new MemoryStorage(),
    private readonly databases = new IDBFactory(),
  ) {}

  /** The same browser again. */
  async openTab() {
    const tab = new Person(this.name, this.storage, this.databases);
    await tab.load();
    return tab;
  }

  /** Loads the page. */
  async load() {
    globalThis.indexedDB = this.databases;
    this.sharing = new SyncSharing(this.storage, page());
    const trouble = await this.sharing.resume();
    this.planner = new Planner(() => {}, this.storage, this.sharing);
    everyone.add(this);
    return trouble;
  }
  /** Closes the page. */
  leave() {
    this.planner.flush();
    roomOf(this)?.close();
    everyone.delete(this);
  }
  async share(name: string, password = PASSWORD) {
    globalThis.indexedDB = this.databases;
    await this.sharing.share(name, password);
  }
  async join(invite: string) {
    globalThis.indexedDB = this.databases;
    await this.sharing.join(invite);
  }
  /** Starts a plan under this name, and leaves it open. */
  addPlan(name: string, item = 'cable') {
    const { planner } = this;
    planner.library.start(item);
    const id = planner.state.planId;
    this.rename(id, name);
    return id;
  }
  rename(id: string, name: string) {
    this.planner.library.startRenaming(id, name);
    this.planner.library.finishRenaming();
    this.planner.flush();
  }
  remove(id: string) {
    this.planner.library.remove(id, '');
    this.planner.flush();
  }
  /** The shared worlds on the list. */
  get shared() {
    return this.planner.worlds.list.filter((w) => w.shared);
  }
  /** Goes back to the first of them. */
  openShared() {
    return this.planner.worlds.switchTo(this.shared[0].id);
  }
  /** The names of all plans, sorted. */
  get plans() {
    return this.planner.state.plans.map((p) => p.name).sort();
  }
}

let dir: string;
let port = 0;
export let server: ReturnType<typeof createServer>;
const everyone = new Set<Person>();
const page = () => `http://localhost:${port}/`;
/**
 * @param pulse how often everyone is asked whether they are still there
 * @param maxGroupBytes the most that one group can hold
 */
export const startServer = async (pulse?: number, maxGroupBytes?: number) => {
  server = createServer({ port, dataDir: dir, siteDir: dir, sharePassword: PASSWORD }, pulse, maxGroupBytes);
  port = await server.listen();
};

beforeEach(async () => {
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('document', { activeElement: null });
  vi.stubGlobal('HTMLElement', class {});
  dir = mkdtempSync(join(tmpdir(), 'groups-'));
  writeFileSync(join(dir, 'index.html'), '<title>App</title>');
  port = 0;
  await startServer();
});
afterEach(async () => {
  everyone.forEach((p) => p.leave());
  await server.close();
  rmSync(dir, { recursive: true });
});

export const person = async (name: string) => {
  const someone = new Person(name);
  await someone.load();
  return someone;
};
/** Ada shares one plan, and Ben joins. */
export const together = async () => {
  const [ada, ben] = [await person('Ada'), await person('Ben')];
  const id = ada.addPlan('Smelter');
  await ada.share('Our server');
  await ben.join(ada.sharing.open!.invite);
  return { ada, ben, id };
};
export const soon = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 20 });
