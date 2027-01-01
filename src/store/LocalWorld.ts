import { cleanUnlocked } from '../core/catalog';
import { cleanPlan } from '../plan/content';
import { mergeContent } from './content';
import { cleanGear, NO_GEAR } from './gear';
import type { WorldContent, WorldPlans } from './world';

export const EMPTY_WORLD: WorldContent = { plans: [], owned: {}, gear: NO_GEAR };

function parse(text: string): WorldContent | null {
  try {
    const data = JSON.parse(text) as Partial<WorldContent> | null;
    if (!Array.isArray(data?.plans)) return null;
    const plans = data.plans
      .filter((p) => p && typeof p.id === 'string' && Array.isArray(p.goals))
      .map((p) => cleanPlan(p.id, p));
    return { plans, owned: cleanUnlocked(data.owned), gear: cleanGear(data.gear) };
  } catch {
    return null;
  }
}

/**
 * One world in the browser's local storage. Reads it again every time, because another tab may have changed it. What it
 * returns is never changed in place.
 */
export class LocalWorld implements WorldPlans {
  /** What could not be written. As long as this is set, it counts together with what another tab has stored since. */
  private unsaved: WorldContent | null = null;
  /** The text that was read last and what it says, because checking many plans takes a while. */
  private known: { text: string; content: WorldContent | null } | null = null;
  /** The text found in storage if it could not be read. A copy is kept next to it. */
  damaged: string | null = null;

  constructor(
    private readonly storage: Storage | null,
    private readonly key: string,
  ) {}

  get isFailing() {
    return !!this.unsaved;
  }
  /** Whether anything that can be trusted is stored. */
  get isSound() {
    this.read();
    return this.damaged === null && this.stored() !== null;
  }

  private stored() {
    try {
      return this.storage?.getItem(this.key) ?? null;
    } catch {
      return null;
    }
  }

  read = (): WorldContent => {
    const text = this.stored();
    const before = this.known?.content ?? EMPTY_WORLD;
    if (text && this.known?.text !== text) {
      this.known = { text, content: parse(text) };
      if (this.unsaved && this.known.content) this.unsaved = mergeContent(before, this.unsaved, this.known.content);
    }
    if (this.unsaved) return this.unsaved;
    // Without a text, someone has cleared the browser under this page, which still knows what was there.
    const content = this.known?.content ?? null;
    if (text && !content) this.setAside(text);
    return content ?? EMPTY_WORLD;
  };

  write = ({ plans, owned, gear }: WorldContent) => {
    const content = { plans, owned, gear };
    const text = JSON.stringify(content);
    try {
      if (!this.storage) throw new Error('No storage');
      if (text !== this.known?.text || this.stored() === null) this.storage.setItem(this.key, text);
      this.unsaved = null;
      this.known = { text, content };
    } catch {
      this.unsaved = content;
    }
  };

  /** The next change would replace the damaged text, so it is copied first. */
  private setAside(text: string) {
    if (this.damaged === text) return;
    this.damaged = text;
    try {
      this.storage?.setItem(`damaged-${this.key}`, text);
    } catch {
      /* The text can still be downloaded from the message about it. */
    }
  }
}
