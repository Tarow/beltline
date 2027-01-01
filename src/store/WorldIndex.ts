import { cleanName, newId } from '../plan/content';

export const INDEX_KEY = 'beltline-worlds';
const WORLD_KEY = 'beltline-world-';
export const worldKey = (id: string) => WORLD_KEY + id;
/** What the first world is called until someone gives it a name. */
export const FIRST_NAME = 'My world';

export interface ListedWorld {
  id: string;
  name: string;
  /** The plan that was open last. */
  plan: string | null;
  /** Its group on the server and the key to it. Null for a world that is only in this browser. */
  shared: { group: string; key: string } | null;
}
interface Stored {
  /** The world that was open last. */
  last: string | null;
  worlds: ListedWorld[];
  /** The keys of groups that were made here, by their id. They stay when the world is left. */
  owned: Record<string, string>;
  /** Null follows the system. */
  dark: boolean | null;
  /** Tells this browser apart from the others that share a world with it. */
  person: string;
}
const NOTHING: Stored = { last: null, worlds: [], owned: {}, dark: null, person: '' };

/** In an address, so that it is the same for everyone who shares the world. */
export const addressOf = ({ id, shared }: ListedWorld) => shared?.group ?? id;

const textOr = <T>(value: unknown, other: T) => (typeof value === 'string' ? value : other);
function cleanWorld(world: Partial<ListedWorld> | null): ListedWorld[] {
  if (typeof world?.id !== 'string') return [];
  const { id, shared } = world;
  const isShared = typeof shared?.group === 'string' && typeof shared.key === 'string';
  return [
    {
      id,
      name: cleanName(world.name) || FIRST_NAME,
      plan: textOr(world.plan, null),
      shared: isShared ? { group: shared.group, key: shared.key } : null,
    },
  ];
}
function parse(text: string): Stored | null {
  try {
    const data = JSON.parse(text) as Partial<Stored> | null;
    if (!Array.isArray(data?.worlds)) return null;
    return {
      last: textOr(data.last, null),
      worlds: data.worlds.flatMap(cleanWorld),
      owned: data.owned && typeof data.owned === 'object' ? data.owned : {},
      dark: typeof data.dark === 'boolean' ? data.dark : null,
      person: textOr(data.person, ''),
    };
  } catch {
    return null;
  }
}

/** The worlds this browser knows, and what counts for all of them. Read again every time, because of other tabs. */
export class WorldIndex {
  private known: Stored = NOTHING;
  private text: string | null = null;
  /** What could not be written. It is done again on top of what another tab has stored since. */
  private unsaved: ((stored: Stored) => Stored)[] = [];
  /** The list could not be read, so the worlds were looked up by themselves. */
  readonly isDamaged: boolean;

  constructor(private readonly storage: Storage | null) {
    const text = this.stored();
    this.isDamaged = text !== null && !parse(text);
    if (text === null || this.isDamaged) this.known = { ...NOTHING, worlds: this.lookUp() };
  }

  get isFailing() {
    return !this.storage || !!this.unsaved.length;
  }

  private stored() {
    try {
      return this.storage?.getItem(INDEX_KEY) ?? null;
    } catch {
      return null;
    }
  }
  /** Finds the worlds without the list. */
  private lookUp(): ListedWorld[] {
    try {
      const keys = Array.from({ length: this.storage?.length ?? 0 }, (_, i) => this.storage!.key(i) ?? '');
      return keys
        .filter((key) => key.startsWith(WORLD_KEY))
        .map((key, i) => ({
          id: key.slice(WORLD_KEY.length),
          name: i ? `${FIRST_NAME} ${i + 1}` : FIRST_NAME,
          plan: null,
          shared: null,
        }));
    } catch {
      return [];
    }
  }

  read(): Stored {
    const text = this.stored();
    // Without a text, someone has cleared the browser under this page, which still knows what was there.
    if (text !== null && text !== this.text) {
      this.text = text;
      this.known = parse(text) ?? this.known;
    }
    return this.unsaved.reduce((stored, redo) => redo(stored), this.known);
  }
  private update(change: (stored: Stored) => Stored) {
    const next = change(this.read());
    const text = JSON.stringify(next);
    if (text === this.stored()) {
      this.unsaved = [];
      return;
    }
    try {
      if (!this.storage) this.known = next;
      else {
        this.storage.setItem(INDEX_KEY, text);
        this.known = next;
        this.text = text;
        this.unsaved = [];
      }
    } catch {
      this.unsaved.push(change);
    }
  }
  change(patch: Partial<Stored>) {
    this.update((stored) => ({ ...stored, ...patch }));
  }

  /** @param ref its id, or the one in its address */
  find = (ref: string | null) => this.read().worlds.find((w) => w.id === ref || w.shared?.group === ref) ?? null;
  /** The one to begin with. */
  first(ref: string | null) {
    const { last, worlds } = this.read();
    return this.find(ref) ?? this.find(last) ?? worlds[0] ?? null;
  }
  /** Adds a world, or replaces what is known about it. */
  put(world: ListedWorld) {
    this.update((stored) => {
      const isNew = !stored.worlds.some((w) => w.id === world.id);
      const worlds = isNew ? [...stored.worlds, world] : stored.worlds.map((w) => (w.id === world.id ? world : w));
      return { ...stored, worlds };
    });
  }
  remove(id: string) {
    this.update((stored) => ({ ...stored, worlds: stored.worlds.filter((w) => w.id !== id) }));
  }

  /** Remembers who may delete a group and replace its key. */
  own(group: string, owner: string) {
    this.update((stored) => ({ ...stored, owned: { ...stored.owned, [group]: owner } }));
  }
  disown(group: string) {
    this.update((stored) => {
      const owned = { ...stored.owned };
      delete owned[group];
      return { ...stored, owned };
    });
  }
  /** Made up once, and then always the same in this browser. */
  get person() {
    if (!this.read().person) this.change({ person: newId() });
    return this.read().person;
  }
}
