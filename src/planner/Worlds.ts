import { mergePlans } from '../plan/mergePlans';
import { addressOf, FIRST_NAME, type ListedWorld } from '../store/WorldIndex';
import { EMPTY_WORLD } from '../store/LocalWorld';
import type { BackupWorld } from '../store/backup';
import { mergeContent, mergeGear } from '../store/content';
import { NO_GEAR } from '../store/gear';
import type { WorldContent } from '../store/world';
import type { Planner } from './Planner';
import { describeProblem, SharingError, type Connected } from './sharing';

/** The worlds of this browser, one for each playthrough, and which one is open. */
export class Worlds {
  /** The last request to open a world. An older one that is finished later is dropped. */
  private opening: symbol | null = null;
  /** The world that is being moved because another tab has shared it. */
  private moving: string | null = null;

  constructor(private readonly planner: Planner) {}

  private get store() {
    return this.planner.store;
  }
  /** With the one that is open, also as long as nothing was done in it. */
  get list(): ListedWorld[] {
    const { open } = this;
    // The app without a server can't open what is shared.
    const listed = this.store.index.read().worlds.filter((w) => !w.shared || this.planner.sharing);
    return listed.some((w) => w.id === open.id) ? listed : [...listed, open];
  }
  get open(): ListedWorld {
    return this.store.world;
  }
  get address() {
    return addressOf(this.open);
  }
  get hasSeveral() {
    return this.list.length > 1;
  }
  /** Its name, where that says more than "Plans". */
  get title(): string | null {
    const { name, shared } = this.open;
    return shared || this.hasSeveral || name !== FIRST_NAME ? name : null;
  }
  /** @param ref its id, or the one in its address */
  find = (ref: string) => this.list.find((w) => w.id === ref || w.shared?.group === ref) ?? null;
  isOpen = (ref: string) => this.find(ref)?.id === this.open.id;
  /** The same name twice would leave open which one is which. */
  freeName(name: string, except?: string) {
    const taken = new Set(
      this.store.index
        .read()
        .worlds.filter((w) => w.id !== except)
        .map((w) => w.name),
    );
    const nameAt = (n: number): string => {
      const next = n > 1 ? `${name} ${n}` : name;
      return taken.has(next) ? nameAt(n + 1) : next;
    };
    return nameAt(1);
  }

  /** Opens another world. False if there is none, or something else was opened in the meantime. */
  async switchTo(ref: string) {
    const opening = (this.opening = Symbol('open'));
    const world = this.find(ref);
    if (!world) return false;
    if (world.id === this.open.id) return true;
    const room = world.shared && (await this.planner.sharing!.connect(world.shared.group));
    if (this.opening !== opening) {
      room?.close();
      return false;
    }
    this.show(world, room);
    return true;
  }
  /** The same, and says what went wrong. */
  async go(ref: string) {
    this.planner.setState({ isOpeningWorld: true });
    try {
      return await this.switchTo(ref);
    } catch (problem) {
      this.planner.say(describeProblem(problem));
      return false;
    } finally {
      this.planner.setState({ isOpeningWorld: false });
    }
  }

  /** @param isGone for when the one before is no longer on the list, so nothing of it is kept */
  private show(world: ListedWorld | null, room: Connected | null = null, isGone = false) {
    const { planner, store } = this;
    this.opening = null;
    // What isn't saved yet still goes where it belongs.
    if (!isGone) planner.saveAll();
    // It was meant for the world that was open.
    planner.saveImport.stop();
    planner.sharing?.use(room, isGone);
    if (world) store.open(world, room?.plans);
    else store.openNew();
    planner.startOver();
  }

  create(name: string) {
    this.planner.saveAll();
    this.show(this.store.add(this.freeName(name)));
  }
  /** A shared one has to be open for that. */
  rename(name: string, id = this.open.id) {
    const { planner, store } = this;
    const world = this.find(id);
    if (!world) return;
    if (world.shared) planner.sharing!.rename(name);
    else {
      if (this.isOpen(id)) store.keep();
      store.index.put({ ...world, name: this.freeName(name, id) });
    }
    planner.setState({});
    planner.backup.update();
  }
  /** Opens one that is only in this browser, after the open one has left the list. */
  private openAnother() {
    this.show(this.list.find((w) => !w.shared && w.id !== this.open.id) ?? null, null, true);
  }
  /** Deletes a world from this browser. */
  remove(id = this.open.id) {
    const { planner, store } = this;
    const isOpen = id === this.open.id;
    store.remove(id);
    if (isOpen) {
      this.openAnother();
      return;
    }
    planner.setState({});
    planner.backup.update();
  }

  /** Puts a world next to the others. Throws if it doesn't fit. */
  addCopy(name: string, content: WorldContent) {
    const { store } = this;
    const copy = store.add(this.freeName(name), content);
    if (!store.localAt(copy.id).isFailing) return copy;
    store.remove(copy.id);
    throw new SharingError("A copy doesn't fit into this browser. Save a backup first, under Settings.");
  }
  /** Takes the open world off the list, and opens the copy of it if there is one. */
  leave(copy: ListedWorld | null) {
    this.store.remove(this.open.id);
    if (copy) this.show(copy, null, true);
    else this.openAnother();
  }

  /** The open world lives on the server from now on. Everything on screen stays. */
  moveTo(room: Connected) {
    const { planner, store } = this;
    planner.sharing!.use(room, false);
    store.open(this.open, room.plans);
    store.forget(this.open.id);
    planner.followStore();
  }

  /** Another tab has changed the list. */
  follow() {
    const { store, planner } = this;
    const { name, shared, id } = this.open;
    if (store.isGone) {
      this.openAnother();
      planner.say(shared ? `You left ${name} in another tab.` : `${name} was deleted in another tab.`);
    } else if (!shared || store.shared) planner.sharing?.followKey();
    else if (this.moving !== id) void this.followShare(shared.group);
  }
  /** Another tab has shared the world that is open here. What was changed here since goes along. */
  private async followShare(group: string) {
    const { store, planner } = this;
    const { id } = this.open;
    if (!planner.sharing) return;
    this.moving = id;
    const own = store.localAt(id);
    const before = own.read();
    try {
      const room = await planner.sharing.connect(group);
      planner.flush();
      room.plans.write(mergeContent(before, own.read(), room.plans.read()));
      if (this.open.id === id && !store.shared && !store.isGone) this.moveTo(room);
      else room.close();
    } catch (problem) {
      planner.say(describeProblem(problem), { label: 'Try again', run: () => this.follow() });
    }
    this.moving = null;
  }

  /** Everything for a file: the worlds of this browser, and the open one also if it is shared. */
  get forBackup() {
    const { name, shared } = this.open;
    const { ownWorlds, shared: room } = this.store;
    return [...ownWorlds, ...(shared && room ? [{ id: `copy-${shared.group}`, name, ...room.read() }] : [])];
  }
  /** Adds the worlds of a backup to those that are here, and the plans to worlds that are here already. */
  restore(worlds: BackupWorld[]) {
    const { planner, store } = this;
    planner.saveAll();
    const hadNothing = !store.index.find(this.open.id);
    const added: ListedWorld[] = [];
    const merged = worlds.map(({ id, name, plans, owned, gear }) => {
      // What is shared by now belongs to others too, so it gets a copy next to it.
      const target = this.find(id)?.shared ? `copy-${id}` : id;
      const isHere = !!store.index.find(target);
      const own = isHere ? store.localAt(target).read() : EMPTY_WORLD;
      const result = mergePlans(own.plans, plans);
      // What has been set here counts more, unless this world had nothing yet.
      const settings = own.plans.length
        ? { owned: own.owned, gear: own.gear }
        : { owned: { ...own.owned, ...owned }, gear: mergeGear(NO_GEAR, own.gear, gear) };
      const content = { plans: result.plans, ...settings };
      if (isHere) store.localAt(target).write(content);
      else added.push(store.add(this.freeName(name), content, target));
      return { isHere, plans: result.added.length, skipped: result.skipped };
    });
    if (hadNothing && added.length) this.show(added[0], null, true);
    else planner.followStore();
    return { added, merged };
  }
}
