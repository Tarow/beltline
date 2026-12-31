import type { Planner } from '../planner/Planner';
import type { Presence } from '../planner/presence';
import { SharingError, type OpenGroup, type Sharing } from '../planner/sharing';
import { mergePlans } from '../plan/mergePlans';
import type { SharedPlans } from '../store/shared';
import { mergeGear } from '../store/content';
import { mergeStored, NO_GEAR } from '../store/Store';
import { isInvite, readInvite, writeInvite } from './invite';
import { Room } from './Room';
import { LIST_KEY, GroupList } from './GroupList';
import * as Y from 'yjs';
import { GroupDoc } from './GroupDoc';
import { GroupServer } from './GroupServer';

/** Shared plans, kept on the server that the app came from. */
export class SyncSharing implements Sharing {
  private readonly list: GroupList;
  private readonly server: GroupServer;
  private planner: Planner | null = null;
  private room: Room | null = null;
  /** The last request to open a group. An older one that is finished later is dropped. */
  private opening: symbol | null = null;
  private readonly pointerListeners = new Set<() => void>();

  /** @param page the address of the app */
  constructor(storage: Storage | null, page = document.baseURI) {
    this.list = new GroupList(storage);
    this.server = new GroupServer(page);
  }

  /** Opens the group that was open last, before the app starts. Returns what went wrong. */
  async resume(): Promise<string> {
    const last = this.list.find(this.list.read().open ?? '');
    if (!last) return '';
    try {
      this.room = await this.enter(last.id);
      return '';
    } catch (error) {
      return `${last.name} couldn't be opened. ${(error as Error).message}`;
    }
  }
  start(planner: Planner): SharedPlans | null {
    this.planner = planner;
    this.follow();
    if (typeof window !== 'undefined')
      window.addEventListener('storage', (e) => {
        if (e.key === LIST_KEY) this.followOtherTab();
      });
    return this.room?.plans ?? null;
  }

  get groups() {
    return this.list.read().groups;
  }
  get open(): OpenGroup | null {
    const { room } = this;
    if (!room) return null;
    const { connection, isWaiting, id } = room;
    const { key = '' } = this.list.find(id) ?? {};
    return {
      id,
      name: this.name,
      connection,
      isWaiting,
      isOwner: !!this.list.read().owned[id],
      invite: writeInvite(this.server.page, { id, key }),
    };
  }
  get sharedElsewhere() {
    const { open, owned } = this.list.read();
    return (!this.room && open && owned[open] && this.list.find(open)) || null;
  }
  get myId() {
    return this.list.me.id;
  }
  get me() {
    return this.list.read().me;
  }
  setMe(name: string) {
    this.list.change({ me: name });
    this.planner?.announce();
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
    const listed = this.room && this.list.find(this.room.id);
    if (!listed) throw new SharingError('These plans are no longer open.');
    return listed;
  }
  versions = async () => {
    const { id, key } = this.asked;
    return this.server.versions(id, key);
  };
  contentAt = async (version: number) => {
    const { id, key } = this.asked;
    const doc = new Y.Doc();
    Y.applyUpdate(doc, await this.server.version(id, key, version));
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

  private readonly person = () => this.list.me;
  private newRoom = (id: string) => new Room(id, this.server.syncAddress, () => this.list.find(id)?.key, this.person);

  private async enter(id: string) {
    const room = this.newRoom(id);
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
  /** The list has the name too, for when the group isn't open. */
  private noteName() {
    const listed = this.room && this.list.find(this.room.id);
    if (listed && listed.name !== this.name) this.list.put({ ...listed, name: this.name });
  }
  private get name() {
    return this.room?.plans.name || 'Shared plans';
  }
  rename(name: string) {
    this.room?.plans.rename(name);
    this.noteName();
    this.planner?.setState({});
  }

  /** Another tab has left a group, or has a new key for it. */
  readonly followOtherTab = () => {
    const { room, planner } = this;
    if (!room || !planner) return;
    const listed = this.list.find(room.id);
    if (listed) {
      if (room.connection === 'refused' && listed.key !== room.usedKey) room.reconnect();
      return;
    }
    const { name } = this;
    this.show(null);
    planner.say(`You left ${name} in another tab.`);
  };

  /** Puts a group on screen. */
  private show(room: Room | null, forget = false) {
    const before = this.room;
    // What isn't saved yet still goes where it belongs.
    this.planner!.flush();
    this.room = room;
    this.list.change({ open: room?.id ?? null });
    this.planner!.openGroup(room?.plans ?? null);
    before?.close(forget);
    this.follow();
  }

  async switchTo(id: string | null) {
    const opening = (this.opening = Symbol('open'));
    if (id === (this.room?.id ?? null)) return;
    const room = id === null ? null : await this.enter(id);
    if (this.opening === opening) this.show(room);
    else room?.close();
  }

  async share(name: string, password: string) {
    const planner = this.planner!;
    const { id, key, owner } = await this.server.create(password);
    this.list.own(id, owner);
    this.list.put({ id, key, name });
    const room = this.newRoom(id);
    const send = () => {
      planner.flush();
      const { plans, game, owned, gear } = planner.store.own();
      room.plans.write({ plans, game, owned, gear });
    };
    try {
      await room.loadCopy();
      await room.untilOnline();
      room.plans.rename(name || 'Shared plans');
      send();
      await room.untilSent();
    } catch (error) {
      room.close(true);
      this.list.remove(id);
      this.list.disown(id);
      await this.server.remove(id, owner).catch(() => {});
      throw error;
    }
    // Whatever was changed while it was on its way.
    send();
    this.show(room);
    // From now on they live on the server.
    planner.store.saveOwn({ ...planner.store.own(), plans: [], game: null });
  }

  isInvite = isInvite;

  async join(text: string) {
    const invite = readInvite(text);
    if (!invite) throw new SharingError("That isn't a complete invite link. Copy the whole link and try again.");
    const { id, key } = invite;
    const known = this.list.find(id);
    // An old or damaged link must not take the place of a key that works.
    if (known && known.key !== key) await this.checkKey(id, key);
    this.list.put({ name: 'Shared plans', ...known, id, key });
    if (this.room?.id === id) {
      if (this.room.usedKey !== key) this.room.reconnect();
      return;
    }
    try {
      await this.switchTo(id);
    } catch (error) {
      if (!known) this.list.remove(id);
      throw error;
    }
  }
  /** Throws if the server doesn't accept it. */
  private async checkKey(id: string, key: string) {
    const room = new Room(id, this.server.syncAddress, () => key, this.person);
    try {
      await room.untilOnline();
    } finally {
      room.close();
    }
  }

  /** Puts the shared plans next to the ones of this browser. Throws if they don't fit, before anything is given up. */
  private keepCopy() {
    const { store } = this.planner!;
    const before = store.own();
    const { plans, game, owned, gear } = this.room!.plans.read();
    const kept = before.game ?? game;
    const merged = mergePlans(before.plans, plans, new Set(kept?.factories.map((f) => f.id)));
    store.saveOwn({
      ...before,
      plans: merged.plans,
      game: kept,
      owned: { ...before.owned, ...owned },
      gear: mergeGear(NO_GEAR, before.gear, gear),
    });
    if (!store.failing) return;
    store.saveOwn(before);
    throw new SharingError("A copy doesn't fit into this browser. Save a backup first, under Settings.");
  }
  private forget(id: string) {
    this.list.remove(id);
    this.show(null, true);
  }

  leave(keepCopy: boolean) {
    const { room, planner } = this;
    if (!room || !planner) return;
    planner.flush();
    if (keepCopy) this.keepCopy();
    this.forget(room.id);
  }

  /** The open group, with the key that only whoever shared it has. */
  private get owned() {
    const listed = this.room && this.list.find(this.room.id);
    const owner = listed && this.list.read().owned[listed.id];
    if (!owner) throw new SharingError('Only whoever shared these plans can do that.');
    return { listed, owner };
  }
  async renewInvite() {
    const { listed, owner } = this.owned;
    const { key } = await this.server.renewKey(listed.id, owner);
    this.list.put({ ...listed, key });
    if (this.room?.id === listed.id) this.room.reconnect();
  }
  async destroy(keepCopy: boolean) {
    const { listed, owner } = this.owned;
    this.planner!.flush();
    const before = this.planner!.store.own();
    if (keepCopy) this.keepCopy();
    const copied = this.planner!.store.own();
    try {
      await this.server.remove(listed.id, owner);
    } catch (error) {
      // Another tab may have saved something in the meantime.
      const { store } = this.planner!;
      if (keepCopy) store.saveOwn(mergeStored(copied, before, store.own()));
      throw error;
    }
    this.list.disown(listed.id);
    if (this.room?.id === listed.id) this.forget(listed.id);
  }
}
