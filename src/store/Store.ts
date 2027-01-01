import { newId } from '../plan/content';
import { mergeGear, mergeUnlocked } from './content';
import { isSame } from './fields';
import { NO_GEAR } from './gear';
import { EMPTY_WORLD, LocalWorld } from './LocalWorld';
import type { WorldContent, WorldPlans } from './world';
import { FIRST_NAME, WorldIndex, worldKey, type ListedWorld } from './WorldIndex';

/** The world that is open, and what counts for all of them. */
export interface StoredData extends WorldContent {
  /** The plan that was open last. Null in a world that never had one. */
  cur: string | null;
  /** Null follows the system. */
  dark: boolean | null;
}
/** What counts for all plans. */
export type Settings = Pick<StoredData, 'owned' | 'gear' | 'dark'>;

/** Null when the browser doesn't allow it, such as in some private windows. */
export const browserStorage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** Puts the settings that changed between `before` and `after` into the other ones. */
export const mergeSettings = (before: Settings, after: Settings, other: Settings): Settings => ({
  owned: mergeUnlocked(before.owned, after.owned, other.owned),
  gear: mergeGear(before.gear, after.gear, other.gear),
  dark: after.dark === before.dark ? other.dark : after.dark,
});

/** All worlds of this browser, one of which is open. */
export class Store {
  /** What is known about the open world. It stays when another tab has deleted it. */
  private seen: ListedWorld;
  /** Nothing was done in the open world yet, so it isn't on the list. */
  private isNew = false;
  /** Where the open world is kept if it is shared. */
  shared: WorldPlans | null = null;
  private readonly locals = new Map<string, LocalWorld>();
  /** Whether everything was there when the page was loaded. */
  readonly isSound: boolean;

  constructor(
    private readonly storage: Storage | null,
    readonly index = new WorldIndex(storage),
  ) {
    const { worlds } = index.read();
    this.isSound = !!worlds.length && !index.isDamaged && worlds.every((w) => w.shared || this.localAt(w.id).isSound);
    const first = worlds.find((w) => !w.shared);
    this.seen = first ?? this.begin();
    // Another tab then begins with the same one.
    if (!worlds.length) index.change({ last: this.seen.id });
  }

  /** A world that is only kept once something is done in it. */
  private begin(): ListedWorld {
    const { last, worlds } = this.index.read();
    this.isNew = true;
    return { id: (!worlds.length && last) || newId(), name: FIRST_NAME, plan: null, shared: null };
  }

  /** The world that is open. */
  get world(): ListedWorld {
    return (this.seen = this.index.find(this.seen.id) ?? this.seen);
  }
  /** Another tab has deleted it or left it. */
  get isGone() {
    return !this.isNew && !this.index.find(this.seen.id);
  }

  /** @param shared where it is kept if it is shared */
  open(world: ListedWorld, shared: WorldPlans | null = null) {
    this.seen = world;
    this.isNew = false;
    this.shared = shared;
    this.index.change({ last: world.id });
  }
  /** For when no other world is left in this browser. */
  openNew() {
    this.shared = null;
    if (!this.index.read().worlds.length) this.open(this.add(FIRST_NAME));
    else this.seen = this.begin();
  }
  add(name: string, content: WorldContent = EMPTY_WORLD, id = newId()): ListedWorld {
    const world = { id, name, plan: null, shared: null };
    this.localAt(id).write(content);
    this.index.put(world);
    return world;
  }
  remove(id: string) {
    this.index.remove(id);
    this.forget(id);
  }
  /** Deletes what this browser itself has of a world. */
  forget(id: string) {
    this.locals.delete(id);
    try {
      this.storage?.removeItem(worldKey(id));
    } catch {
      /* Then it was never stored either. */
    }
  }
  /** Keeps the open world even if nothing was done in it yet. */
  keep() {
    if (!this.isNew) return;
    this.isNew = false;
    if (this.index.find(this.seen.id)) return;
    this.localAt(this.seen.id).write(EMPTY_WORLD);
    this.index.put(this.seen);
  }

  /** A world in this browser. */
  localAt(id: string): LocalWorld {
    const known = this.locals.get(id) ?? new LocalWorld(this.storage, worldKey(id));
    this.locals.set(id, known);
    return known;
  }
  /** All of them that aren't shared. */
  get ownWorlds() {
    return this.index
      .read()
      .worlds.filter((w) => !w.shared)
      .map(({ id, name }) => ({ id, name, ...this.localAt(id).read() }));
  }

  /** Whether plans only last until the page is closed. */
  get failing() {
    return this.index.isFailing || [...this.locals.values()].some((w) => w.isFailing);
  }
  /** The text of the open world if it could not be read. */
  get damaged() {
    return this.shared ? null : this.localAt(this.seen.id).damaged;
  }

  load(): StoredData {
    const content = (this.shared ?? this.localAt(this.seen.id)).read();
    return { ...content, cur: this.world.plan, dark: this.index.read().dark };
  }
  save({ cur, dark, plans, owned, gear }: StoredData) {
    if (this.index.read().dark !== dark) this.index.change({ dark });
    const isUsed =
      !!this.index.find(this.seen.id) || plans.length || Object.keys(owned).length || !isSame(gear, NO_GEAR);
    if (isUsed) this.keep();
    const content = { plans, owned, gear };
    this.shared?.write(content);
    // A world that was deleted would come back for everyone in this browser.
    if (this.isNew || this.isGone) return;
    if (!this.shared) this.localAt(this.seen.id).write(content);
    // It is also written again if the browser was cleared in the meantime.
    this.index.put({ ...this.world, plan: cur });
  }
}
