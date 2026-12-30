import * as Y from 'yjs';
import { cleanUnlocked } from '../core/catalog';
import { cleanGame } from '../game/clean';
import type { Game } from '../game/types';
import { cleanName, isUsablePlan, packPlan, unpackPlan, type SavedPlan } from '../plan/content';
import {
  ALL,
  contentChanges,
  fromSections,
  isSame,
  mergeContent,
  SECTIONS,
  toSections,
  type Content,
  type Sections,
} from '../store/content';
import { fromFields, patchFields, toFields, type Fields, type RecordChange } from '../store/fields';
import { describeChanges, describeReturn, forAll } from '../store/log';
import type { GroupContent, SharedPlans } from '../store/shared';
import { cleanGear } from '../store/Store';
import type { Unlocked } from '../types';
import type { Me } from './GroupList';
import { GroupLog } from './GroupLog';

type YRecord = Y.Map<unknown>;
type Section = keyof Sections;

/** Changes made here, to tell them apart from what others send. */
export const LOCAL = 'local';

/**
 * The plans of a group as a Yjs document, which merges the changes of several people. Every plan is a flat map of its
 * fields, so two changes only meet when they are about the same field, and then everyone ends up with the same one of
 * them.
 */
export class GroupDoc implements SharedPlans {
  /** As it was last read. Null once someone else has changed something. */
  private known: GroupContent | null = null;
  private last: GroupContent | null = null;
  private readonly touched = new Set<string>();
  private readonly raw: Sections = { plans: {}, info: {} };
  /** What came out of checking a save, which takes a while and gives the same every time. */
  private readonly games = new WeakMap<object, Game>();

  readonly log: GroupLog;
  /** The next change brings back how the plans were then. */
  returnsTo: number | null = null;

  /** @param me who goes into the history */
  constructor(
    readonly doc: Y.Doc,
    private readonly me: () => Pick<Me, 'id' | 'name'> = () => ({ id: '', name: '' }),
  ) {
    this.log = new GroupLog(doc.getArray('log'));
    SECTIONS.forEach((section) => {
      this.section(section).observeDeep((events, { origin }) => {
        events.forEach((e) => {
          if (e.path.length) this.touched.add(`${section}/${String(e.path[0])}`);
          else e.changes.keys.forEach((_, id) => this.touched.add(`${section}/${id}`));
        });
        if (origin !== LOCAL) this.known = null;
      });
      this.section(section).forEach((_, id) => this.touched.add(`${section}/${id}`));
    });
    [this.owned, this.gear].forEach((map) =>
      map.observe((_, { origin }) => {
        if (origin !== LOCAL) this.known = null;
      }),
    );
  }

  private section(name: Section) {
    return this.doc.getMap<YRecord>(name);
  }
  private get owned() {
    return this.doc.getMap<number>('owned');
  }
  private get gear() {
    return this.doc.getMap<number>('gear');
  }
  private get about() {
    return this.doc.getMap<unknown>('about');
  }

  get name() {
    return cleanName(this.about.get('name'));
  }
  rename(name: string) {
    this.doc.transact(() => this.about.set('name', name), LOCAL);
  }

  /** False until a first version of it has arrived. */
  get hasContent() {
    return this.section('info').size > 0;
  }

  /** Reads it, and checks it like anything that someone else wrote. */
  read(): GroupContent {
    if (this.known) return this.known;
    this.touched.forEach((key) => {
      const [section, id] = [key.slice(0, key.indexOf('/')) as Section, key.slice(key.indexOf('/') + 1)];
      const record = this.section(section).get(id);
      if (record instanceof Y.Map) this.raw[section] = { ...this.raw[section], [id]: fromFields(fieldsOf(record)) };
      else if (Object.hasOwn(this.raw[section], id)) {
        this.raw[section] = { ...this.raw[section] };
        delete this.raw[section][id];
      }
    });
    this.touched.clear();
    const owned = cleanUnlocked(Object.fromEntries(this.owned.entries()));
    this.known = {
      ...this.readContent(),
      owned: this.last && isSame(owned, this.last.owned) ? this.last.owned : owned,
      gear: cleanGear(Object.fromEntries(this.gear.entries())),
    };
    this.last = this.known;
    return this.known;
  }
  private readContent(): Content {
    const { order, game: rawGame } = (this.raw.info[ALL] ?? {}) as { order?: unknown; game?: unknown };
    const content = fromSections({
      plans: Object.fromEntries(Object.entries(this.raw.plans).flatMap(([id, raw]) => cleanPlan(id, raw))),
      info: {
        [ALL]: {
          order: Array.isArray(order) ? order.filter((id) => typeof id === 'string') : [],
          game: this.readGame(rawGame),
        },
      },
    });
    if (!this.last) return content;
    // What stays the same stays the same object, which saves working it out again.
    const { plans, game } = mergeContent(this.last, content, this.last);
    if (game && rawGame && typeof rawGame === 'object') this.games.set(rawGame, game);
    return { plans, game };
  }
  private readGame(raw: unknown) {
    if (!raw || typeof raw !== 'object') return null;
    const game = this.games.get(raw) ?? cleanGame(raw);
    if (game) this.games.set(raw, game);
    return game;
  }

  /** Writes down what differs from what was read last, and nothing else. */
  write(next: GroupContent) {
    const now = this.read();
    const changes = contentChanges(now, next);
    const isNew = !this.hasContent;
    const others = [
      ...(isSame(now.owned, next.owned) ? [] : ['recipes']),
      ...(isSame({ ...now.gear, overlap: 0 }, { ...next.gear, overlap: 0 }) ? [] : ['gear']),
      ...(now.gear.overlap === next.gear.overlap ? [] : ['overlap']),
    ];
    const describe = () => {
      if (isNew) return [forAll('added', [])];
      if (this.returnsTo !== null) return [describeReturn(this.returnsTo)];
      return describeChanges(changes, now, next, others);
    };
    this.doc.transact(() => {
      if (isNew) this.section('info').set(ALL, recordOf(toFields(toSections(next).info[ALL])));
      else changes.info.forEach((change, id) => apply(this.section('info'), id, change));
      changes.plans.forEach((change, id) => apply(this.section('plans'), id, change));
      writeValues(this.owned, now.owned, next.owned);
      writeValues(this.gear, { ...now.gear }, { ...next.gear });
      this.log.add(describe(), this.me());
    }, LOCAL);
    this.last = this.known = next;
  }
}

/** Nothing if it makes no sense. */
const cleanPlan = (id: string, raw: object): [string, SavedPlan][] =>
  isUsablePlan(raw)
    ? [[id, { id, name: cleanName((raw as { name?: unknown }).name), ...packPlan(unpackPlan(raw)) }]]
    : [];

const recordOf = (fields: Fields): YRecord => new Y.Map([...fields]);

function apply(section: Y.Map<YRecord>, id: string, change: RecordChange) {
  if (change.is === 'removed') section.delete(id);
  else if (change.is === 'added') section.set(id, recordOf(change.fields));
  else {
    const record = section.get(id);
    if (record) patchFields(record, change);
  }
}

function writeValues(map: Y.Map<number>, before: Unlocked, after: Unlocked) {
  Object.keys(before).forEach((key) => {
    if (!(key in after)) map.delete(key);
  });
  Object.entries(after).forEach(([key, value]) => {
    if (before[key] !== value) map.set(key, value);
  });
}

/** The fields of a record, in the same order for everyone, whoever wrote first. */
const fieldsOf = (record: YRecord): Fields =>
  new Map([...record.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
