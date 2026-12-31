import { cleanUnlocked } from '../core/catalog';
import { BELT_SPEEDS, PIPE_SPEEDS } from '../data/buildCosts';
import type { MinerTier, Unlocked } from '../types';
import { cleanPlan, DEFAULT_MINER, type SavedPlan } from '../plan/content';
import { cleanGame } from '../game/clean';
import { mergeContent, mergeGear, mergeUnlocked } from './content';
import type { Game } from '../game/types';
import type { SharedPlans } from './shared';

export const STORAGE_KEY = 'beltline';
export const DAMAGED_KEY = `${STORAGE_KEY}-damaged`;

/** What every plan goes by. */
export interface Gear {
  /** Best belt and pipe the player can build. 0 is not set. */
  belt: number;
  pipe: number;
  /** What new plans start with. Each plan then has its own. */
  miner: MinerTier;
  /** 1 when plans may use the same nodes, 0 when they keep off each other's. */
  overlap: number;
}
export const NO_GEAR: Gear = { belt: 0, pipe: 0, miner: DEFAULT_MINER, overlap: 0 };
/** What counts for all plans. */
export type Settings = Pick<StoredData, 'owned' | 'gear' | 'dark'>;
export interface StoredData {
  /** The plan that was open last. Null in a browser that never had one. */
  cur: string | null;
  plans: SavedPlan[];
  /** What the last save said. Null until someone uploads one. */
  game: Game | null;
  owned: Unlocked;
  /** Null follows the system. */
  dark: boolean | null;
  gear: Gear;
}
const NOTHING: StoredData = { cur: null, plans: [], game: null, owned: {}, dark: null, gear: NO_GEAR };

export const cleanGear = (gear?: Partial<Gear>): Gear => ({
  belt: Number.isInteger(gear?.belt) && BELT_SPEEDS[gear!.belt! - 1] ? gear!.belt! : 0,
  pipe: Number.isInteger(gear?.pipe) && PIPE_SPEEDS[gear!.pipe! - 1] ? gear!.pipe! : 0,
  miner: gear?.miner === 1 || gear?.miner === 3 ? gear.miner : DEFAULT_MINER,
  overlap: gear?.overlap === 1 ? 1 : 0,
});

/** Null when the browser doesn't allow it, such as in some private windows. */
export const browserStorage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

function parse(text: string): StoredData | null {
  try {
    const data = JSON.parse(text) as Partial<StoredData> | null;
    if (!Array.isArray(data?.plans)) return null;
    const plans = data.plans
      .filter((p) => p && typeof p.id === 'string' && Array.isArray(p.goals))
      .map((p) => cleanPlan(p.id, p));
    return {
      cur: typeof data.cur === 'string' ? data.cur : null,
      plans,
      game: cleanGame(data.game),
      owned: cleanUnlocked(data.owned),
      dark: typeof data.dark === 'boolean' ? data.dark : null,
      gear: cleanGear(data.gear),
    };
  } catch {
    return null;
  }
}

/** Puts the settings that changed between `before` and `after` into the other ones. */
export const mergeSettings = (before: Settings, after: Settings, other: Settings): Settings => ({
  owned: mergeUnlocked(before.owned, after.owned, other.owned),
  gear: mergeGear(before.gear, after.gear, other.gear),
  dark: after.dark === before.dark ? other.dark : after.dark,
});
/** Puts what changed between `before` and `after` into the other one. */
export const mergeStored = (before: StoredData, after: StoredData, other: StoredData): StoredData => ({
  ...after,
  ...mergeContent(before, after, other),
  ...mergeSettings(before, after, other),
});

/**
 * All plans and the last save, kept in the browser's local storage. Reads it again every time, because another tab may have
 * changed it. What it returns is never changed in place.
 */
export class Store {
  /** What could not be written. As long as this is set, it counts together with what another tab has stored since. */
  private unsaved: StoredData | null = null;
  /** The text that was read last and what it says, because checking a whole save takes a while. */
  private known: { text: string; data: StoredData | null } | null = null;
  /** The text found in storage if it could not be read. A copy is kept under `DAMAGED_KEY`. */
  damaged: string | null = null;
  /** The group that is open. As long as there is one, its plans take the place of the ones kept here. */
  shared: SharedPlans | null = null;

  constructor(private readonly storage: Storage | null) {}

  /** Whether plans only last until the page is closed. */
  get failing() {
    return !this.storage || !!this.unsaved;
  }

  /** Whether anything that can be trusted is stored. */
  get isSound() {
    return this.damaged === null && this.read(STORAGE_KEY) !== null;
  }

  load(): StoredData {
    return this.shared ? { ...this.own(), ...this.shared.read() } : this.own();
  }
  /** Without what is shared. */
  own(): StoredData {
    const text = this.read(STORAGE_KEY);
    const before = this.known?.data ?? NOTHING;
    if (text && this.known?.text !== text) {
      this.known = { text, data: parse(text) };
      if (this.unsaved && this.known.data) this.unsaved = mergeStored(before, this.unsaved, this.known.data);
    }
    if (this.unsaved) return this.unsaved;
    // Without a text, someone has cleared the browser under this page, which still knows what was there.
    const data = this.known?.data ?? null;
    if (text && !data) this.setAside(text);
    return data ?? NOTHING;
  }

  save(data: StoredData) {
    if (!this.shared) {
      this.saveOwn(data);
      return;
    }
    const { plans, game, owned, gear } = data;
    this.shared.write({ plans, game, owned, gear });
    const own = this.own();
    this.saveOwn({ ...data, plans: own.plans, game: own.game, owned: own.owned, gear: own.gear });
  }
  saveOwn(data: StoredData) {
    const text = JSON.stringify(data);
    try {
      if (!this.storage) throw new Error('No storage');
      this.storage.setItem(STORAGE_KEY, text);
      this.unsaved = null;
      this.known = { text, data };
    } catch {
      this.unsaved = data;
    }
  }

  private read(key: string) {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  /** The next save would replace the damaged text, so it is copied first. */
  private setAside(text: string) {
    if (this.damaged === text) return;
    this.damaged = text;
    try {
      this.storage?.setItem(DAMAGED_KEY, text);
    } catch {
      /* The text can still be downloaded from the message about it. */
    }
  }
}
