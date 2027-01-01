import type { Planner } from '../planner/Planner';
import type { Presence } from '../planner/presence';
import { addressedWorld } from '../planner/routes';
import { SharingError, type Connected, type OpenGroup, type Sharing } from '../planner/sharing';
import { WorldIndex, type ListedWorld } from '../store/WorldIndex';
import { isInvite, readInvite, writeInvite } from './invite';
import type { Me } from './People';
import { Room } from './Room';
import * as Y from 'yjs';
import { GroupDoc } from './GroupDoc';
import { GroupServer } from './GroupServer';

const UNNAMED = 'Shared world';

/** Shared worlds, kept on the server that the app came from. */
export class SyncSharing implements Sharing {
  readonly index: WorldIndex;
  private readonly server: GroupServer;
  private planner: Planner | null = null;
  private room: Room | null = null;
  private readonly pointerListeners = new Set<() => void>();

  /** @param page the address of the app */
  constructor(storage: Storage | null, page = document.baseURI) {
    this.index = new WorldIndex(storage);
    this.server = new GroupServer(page);
  }

  /** Gets the world to begin with ready if it is shared, before the app starts. Returns what went wrong. */
  async resume(): Promise<string> {
    const first = this.index.first(addressedWorld());
    if (!first?.shared) return '';
    try {
      this.room = await this.connect(first.shared.group);
      return '';
    } catch (error) {
      return `${first.name} couldn't be opened. ${(error as Error).message}`;
    }
  }
  start(planner: Planner) {
    this.planner = planner;
    this.follow();
    const { room } = this;
    const world = room && this.index.find(room.id);
    return world && { world, plans: room.plans };
  }

  get open(): OpenGroup | null {
    const { room } = this;
    if (!room) return null;
    const { connection, isWaiting, id } = room;
    return {
      id,
      name: this.name,
      connection,
      isWaiting,
      isOwner: !!this.index.read().owned[id],
      invite: writeInvite(this.server.page, { id, key: this.keyOf(id) ?? '' }),
    };
  }
  private keyOf = (group: string) => this.index.find(group)?.shared?.key;
  get myId() {
    return this.index.person;
  }

  get people() {
    return this.room?.people.others ?? [];
  }
  tell(presence: Presence) {
    this.room?.people.show(presence);
  }
  watchPointers = (listener: () => void) => {
    this.pointerListeners.add(listener);
    return () => void this.pointerListeners.delete(listener);
  };
  get log() {
    return this.room?.plans.log.read() ?? [];
  }

  /** The open group, for what is asked of the server about it. */
  private get asked() {
    const shared = this.room && this.index.find(this.room.id)?.shared;
    if (!shared) throw new SharingError('This world is no longer open.');
    return shared;
  }
  versions = async () => {
    const { group, key } = this.asked;
    return this.server.versions(group, key);
  };
  contentAt = async (version: number) => {
    const { group, key } = this.asked;
    const doc = new Y.Doc();
    Y.applyUpdate(doc, await this.server.version(group, key, version));
    return new GroupDoc(doc).read();
  };

  returnTo = (version: number, change: () => void) => {
    const plans = this.room?.plans;
    if (plans) plans.returnsTo = version;
    try {
      change();
    } finally {
      if (plans) plans.returnsTo = null;
    }
  };

  private readonly person = (): Me => {
    const id = this.index.person;
    return { id, color: [...id].reduce((sum, c) => sum + c.charCodeAt(0), 0) };
  };
  private newRoom = (id: string, key?: string) =>
    new Room(id, this.server.syncAddress, () => this.keyOf(id) ?? key, this.person);

  async connect(group: string) {
    const room = this.newRoom(group);
    try {
      await room.loadCopy();
      await room.untilFilled();
      // Whatever is in there has to be readable, before the app relies on it.
      room.plans.read();
      return room;
    } catch (error) {
      room.close();
      throw error;
    }
  }
  use(next: Connected | null, isGone: boolean) {
    const before = this.room;
    this.room = next as Room | null;
    before?.close(isGone);
    this.follow();
  }

  /** Tells the app what happens in the open group. */
  private follow() {
    const { room, planner } = this;
    if (!room || !planner) return;
    room.onStatus = () => planner.setState({});
    room.people.onChange = () => {
      planner.setState({});
      // The button that goes to someone leaves with that person.
      planner.focus.rescue();
    };
    room.people.onPointer = () => this.pointerListeners.forEach((listener) => listener());
    room.onRemoteChange = () => {
      planner.followStore();
      this.noteName();
    };
    this.noteName();
  }
  /** The list has the name too, for when the world isn't open. */
  private noteName() {
    const listed = this.room && this.index.find(this.room.id);
    if (listed && listed.name !== this.name) this.index.put({ ...listed, name: this.name });
  }
  private get name() {
    return this.room?.plans.name || UNNAMED;
  }
  rename(name: string) {
    this.room?.plans.rename(name);
    this.noteName();
    this.planner?.setState({});
  }
  followKey() {
    const { room } = this;
    if (room?.connection === 'refused' && this.keyOf(room.id) !== room.usedKey) room.reconnect();
  }

  async share(name: string, password: string) {
    const { store, worlds } = this.planner!;
    store.keep();
    const { id: world } = worlds.open;
    const { id: group, key, owner } = await this.server.create(password);
    const room = this.newRoom(group, key);
    const send = () => {
      this.planner!.flush();
      room.plans.write(store.localAt(world).read());
    };
    try {
      await room.loadCopy();
      await room.untilOnline();
      room.plans.rename(name || UNNAMED);
      send();
      await room.untilSent();
      const listed = this.index.find(world);
      if (!listed || listed.shared) throw new SharingError('This world was changed in another tab. Try again.');
      // Whatever was changed while it was on its way.
      send();
      this.index.own(group, owner);
      this.index.put({ ...listed, name: room.plans.name, shared: { group, key } });
    } catch (error) {
      room.close(true);
      await this.server.remove(group, owner).catch(() => {});
      throw error;
    }
    if (worlds.open.id === world) {
      worlds.moveTo(room);
      return;
    }
    // Another one was opened in the meantime. What is still on its way goes first.
    store.forget(world);
    await room.untilSent().catch(() => {});
    room.close();
  }

  isInvite = isInvite;

  async join(text: string) {
    const invite = readInvite(text);
    if (!invite) throw new SharingError('Damaged or incomplete link. Copy it again.');
    const { id: group, key } = invite;
    const known = this.index.find(group);
    // An old or damaged link must not take the place of a key that works.
    if (known?.shared && known.shared.key !== key) await this.checkKey(group, key);
    const world: ListedWorld = { id: group, name: UNNAMED, plan: null, ...known, shared: { group, key } };
    this.index.put(world);
    if (this.room?.id === group) {
      if (this.room.usedKey !== key) this.room.reconnect();
      return;
    }
    try {
      await this.planner!.worlds.switchTo(world.id);
    } catch (error) {
      if (!known) this.index.remove(world.id);
      throw error;
    }
  }
  /** Throws if the server doesn't accept it. */
  private async checkKey(group: string, key: string) {
    const room = new Room(group, this.server.syncAddress, () => key, this.person);
    try {
      await room.untilOnline();
    } finally {
      room.close();
    }
  }

  /** The open world as one that is only in this browser. */
  private copy() {
    return this.planner!.worlds.addCopy(this.name, this.room!.plans.read());
  }
  leave(keepCopy: boolean) {
    const { room, planner } = this;
    if (!room || !planner) return;
    planner.flush();
    planner.worlds.leave(keepCopy ? this.copy() : null);
  }

  /** The open group, with the key that only whoever shared it has. */
  private get owned() {
    const listed = this.room && this.index.find(this.room.id);
    const owner = listed?.shared && this.index.read().owned[listed.shared.group];
    if (!listed?.shared || !owner) throw new SharingError('Only whoever shared this world can do that.');
    return { listed, group: listed.shared.group, owner };
  }
  async renewInvite() {
    const { listed, group, owner } = this.owned;
    const { key } = await this.server.renewKey(group, owner);
    this.index.put({ ...listed, shared: { group, key } });
    if (this.room?.id === group) this.room.reconnect();
  }
  async destroy(keepCopy: boolean) {
    const { group, owner } = this.owned;
    const planner = this.planner!;
    planner.flush();
    const copy = keepCopy ? this.copy() : null;
    try {
      await this.server.remove(group, owner);
    } catch (error) {
      if (copy) planner.store.remove(copy.id);
      throw error;
    }
    this.index.disown(group);
    if (this.room?.id === group) planner.worlds.leave(copy);
    else this.index.remove(this.index.find(group)?.id ?? group);
  }
}
