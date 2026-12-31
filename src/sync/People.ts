import type { Awareness } from 'y-protocols/awareness';
import { MAX_PERSON_NAME, type Colleague, type Presence } from '../planner/presence';
import type { Point } from '../types';
import type { Me } from './GroupList';

const COLORS = 8;
/** Pointers move too often to send every place they pass. */
const SEND_MS = 60;
/** Far more than play on one server. */
const MAX_PEOPLE = 50;
/** Nobody has a place outside of this, in metres. */
const EDGE = 20_000;

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 60;
const idOf = (v: unknown) => (isId(v) ? v : null);
const pointOf = (v: unknown): Point | null => {
  const { x, y } = (v ?? {}) as Partial<Point>;
  const isPlace = [x, y].every((n) => typeof n === 'number' && Math.abs(n) <= EDGE);
  return isPlace ? { x: x!, y: y! } : null;
};

/** Checks what someone else sent, like anything that comes from others. */
export function readColleague(state: unknown): Colleague | null {
  if (!state || typeof state !== 'object') return null;
  const s = state as Partial<Record<keyof Colleague, unknown>>;
  if (!isId(s.id)) return null;
  return {
    id: s.id,
    name: typeof s.name === 'string' && s.name.trim() ? s.name.trim().slice(0, MAX_PERSON_NAME) : 'Someone',
    color: Number.isInteger(s.color) ? Math.abs(s.color as number) % COLORS : 0,
    isAway: !!s.isAway,
    onMap: !!s.onMap,
    plan: idOf(s.plan),
    part: idOf(s.part),
    carried: pointOf(s.carried),
    pointer: pointOf(s.pointer),
  };
}

/** Who else is in the open group, and what they see of this person. Yjs calls this awareness. */
export class People {
  /** Everyone else, each person once. */
  others: Colleague[] = [];
  /** Called when someone comes, goes or does something. Pointers have a call of their own, because they never rest. */
  onChange = () => {};
  onPointer = () => {};

  private awareness: Awareness | null = null;
  private presence: Presence | null = null;
  private sent = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** What every tab of someone said last, and when that was. */
  private readonly heard = new Map<number, { text: string; at: number }>();

  constructor(private readonly me: () => Me) {}

  /** @param awareness comes with every connection */
  attach(awareness: Awareness | null) {
    // The others only listen to what is newer than the last thing they heard from this page.
    const last = this.awareness?.meta.get(this.awareness.clientID);
    if (awareness && last) awareness.meta.set(awareness.clientID, { ...last, clock: last.clock + 1 });
    this.awareness = awareness;
    this.sent = '';
    this.heard.clear();
    awareness?.on('change', () => {
      if (awareness === this.awareness) this.read(awareness);
    });
    this.send();
  }

  /** Tells the others, soon. */
  show(presence: Presence) {
    this.presence = presence;
    this.timer ??= setTimeout(() => this.send(), SEND_MS);
  }
  /** The connection is gone. Yjs would ignore what it has heard before, also from people who are back. */
  forget() {
    const { awareness } = this;
    if (!awareness) return;
    [...awareness.meta.keys()].filter((id) => id !== awareness.clientID).forEach((id) => awareness.meta.delete(id));
    this.heard.clear();
  }
  /**
   * After a break, and whenever the server asks. Yjs forgets people it hasn't heard of for 30 seconds, and a page in the
   * background, such as behind the game, may only wake up by itself once a minute.
   */
  sendAgain() {
    this.sent = '';
    this.send();
  }
  private send() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.presence || !this.awareness) return;
    const { id, name, color } = this.me();
    const state: Colleague = { ...this.presence, id, name, color: this.freeColor(id, color) };
    const text = JSON.stringify(state);
    if (text === this.sent) return;
    this.sent = text;
    this.awareness.setLocalState(state);
  }
  /** Two people don't share a color. The one whose id comes later takes another one. */
  private freeColor(id: string, own: number) {
    const taken = new Set(this.others.filter((o) => o.id < id).map((o) => o.color));
    const free = Array.from({ length: COLORS }, (_, i) => (own + i) % COLORS).find((c) => !taken.has(c));
    return free ?? own;
  }

  private read(awareness: Awareness) {
    const me = this.me().id;
    const latest = new Map<string, { person: Colleague; at: number }>();
    [...awareness.getStates()].slice(0, MAX_PEOPLE).forEach(([client, state]) => {
      const person = readColleague(state);
      if (!person || client === awareness.clientID || person.id === me) return;
      // Someone with several tabs is where they did something last, as long as that is in this group.
      const at = person.isAway ? 0 : this.lastActive(client, person);
      const known = latest.get(person.id);
      if (!known || known.at < at) latest.set(person.id, { person, at });
    });
    const before = this.others;
    this.others = [...latest.values()].map(({ person }) => person).sort((a, b) => (a.id < b.id ? -1 : 1));
    if (withoutPointers(before) !== withoutPointers(this.others)) {
      this.onChange();
      // Someone may have come with the same color.
      this.send();
    }
    this.onPointer();
  }

  /** When someone last did something there. Yjs only knows when it heard of them. */
  private lastActive(client: number, person: Colleague) {
    const text = JSON.stringify(person);
    const known = this.heard.get(client);
    if (known?.text === text) return known.at;
    const at = Date.now();
    this.heard.set(client, { text, at });
    return at;
  }

  close() {
    clearTimeout(this.timer);
    this.awareness = null;
    this.others = [];
    this.onChange = this.onPointer = () => {};
  }
}

const withoutPointers = (people: Colleague[]) => JSON.stringify(people.map((p) => ({ ...p, pointer: null })));
