import { newId } from '../plan/content';

export const LIST_KEY = 'beltline-shared';

export interface ListedGroup {
  id: string;
  name: string;
  key: string;
}
/** This person, as the others see them. */
export interface Me {
  id: string;
  name: string;
  color: number;
}
interface Stored {
  me: string;
  /** Tells people apart who have the same name. */
  person: string;
  /** The one that was open last. Null is for the plans of this browser. */
  open: string | null;
  groups: ListedGroup[];
  /** The keys of groups that were made here, by their id. They stay when the group is left. */
  owned: Record<string, string>;
}

const isListed = (g: Partial<ListedGroup> | null): g is ListedGroup =>
  typeof g?.id === 'string' && typeof g.key === 'string' && typeof g.name === 'string';

/** The groups this browser knows, with the keys to them. Read again every time, because of other tabs. */
export class GroupList {
  /** What counts when the browser doesn't store anything. */
  private known: Stored = { me: '', person: '', open: null, groups: [], owned: {} };

  constructor(private readonly storage: Storage | null) {}

  read(): Stored {
    try {
      const text = this.storage?.getItem(LIST_KEY);
      if (!text) return this.known;
      const { me, person, open, groups, owned } = JSON.parse(text) as Partial<Stored>;
      this.known = {
        me: typeof me === 'string' ? me : '',
        person: typeof person === 'string' ? person : '',
        open: typeof open === 'string' ? open : null,
        groups: Array.isArray(groups) ? groups.filter(isListed) : [],
        owned: owned && typeof owned === 'object' ? owned : {},
      };
    } catch {
      /* What is known is still the best there is. */
    }
    return this.known;
  }
  change(patch: Partial<Stored>) {
    this.known = { ...this.read(), ...patch };
    try {
      this.storage?.setItem(LIST_KEY, JSON.stringify(this.known));
    } catch {
      /* Then it lasts until the page is closed. */
    }
  }

  /** Made up once, and then always the same in this browser. */
  get me(): Me {
    if (!this.read().person) this.change({ person: newId() });
    const { me: name, person: id } = this.known;
    return { id, name, color: [...id].reduce((sum, c) => sum + c.charCodeAt(0), 0) };
  }

  find = (id: string) => this.read().groups.find((g) => g.id === id) ?? null;
  put(group: ListedGroup) {
    const { groups } = this.read();
    const isNew = !groups.some((g) => g.id === group.id);
    this.change({ groups: isNew ? [...groups, group] : groups.map((g) => (g.id === group.id ? group : g)) });
  }
  /** Remembers who may delete a group and replace its key. */
  own(id: string, owner: string) {
    this.change({ owned: { ...this.read().owned, [id]: owner } });
  }
  disown(id: string) {
    const owned = { ...this.read().owned };
    delete owned[id];
    this.change({ owned });
  }
  remove(id: string) {
    this.change({ groups: this.read().groups.filter((g) => g.id !== id) });
  }
}
