import * as Y from 'yjs';
import { cleanUnlocked } from '../core/catalog';
import { cleanName, cleanPlan, isUsablePlan, type SavedPlan } from '../plan/content';
import { inOrder, mergePlanLists, orderOf, planChanges } from '../store/content';
import {
  fromFields,
  isSame,
  patchFields,
  toFields,
  type Fields,
  type RecordChange,
  type Records,
} from '../store/fields';
import { describeChanges, describeReturn, forAll } from '../store/log';
import type { GroupContent, SharedPlans } from '../store/shared';
import { cleanGear } from '../store/Store';
import type { Unlocked } from '../types';
import type { Me } from './GroupList';
import { GroupLog } from './GroupLog';

type YRecord = Y.Map<unknown>;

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
  private readonly raw: Records = {};

  readonly log: GroupLog;
  /** The next change brings back how the plans were then. */
  returnsTo: number | null = null;

  /** @param me who goes into the history */
  constructor(
    readonly doc: Y.Doc,
    private readonly me: () => Pick<Me, 'id' | 'name'> = () => ({ id: '', name: '' }),
  ) {
    this.log = new GroupLog(doc.getArray('log'));
    this.plans.observeDeep((events, { origin }) => {
      events.forEach((e) => {
        if (e.path.length) this.touched.add(String(e.path[0]));
        else e.changes.keys.forEach((_, id) => this.touched.add(id));
      });
      if (origin !== LOCAL) this.known = null;
    });
    this.plans.forEach((_, id) => this.touched.add(id));
    [this.about, this.owned, this.gear].forEach((map) =>
      map.observe((_, { origin }) => {
        if (origin !== LOCAL) this.known = null;
      }),
    );
  }

  private get plans() {
    return this.doc.getMap<YRecord>('plans');
  }
  private get owned() {
    return this.doc.getMap<number>('owned');
  }
  private get gear() {
    return this.doc.getMap<number>('gear');
  }
  /** Its name, and the order of the plans. */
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
    return this.about.has('order');
  }

  /** Reads it, and checks it like anything that someone else wrote. */
  read(): GroupContent {
    if (this.known) return this.known;
    this.touched.forEach((id) => {
      const record = this.plans.get(id);
      if (record instanceof Y.Map) this.raw[id] = fromFields(fieldsOf(record));
      else delete this.raw[id];
    });
    this.touched.clear();
    const owned = cleanUnlocked(Object.fromEntries(this.owned.entries()));
    this.known = {
      plans: this.readPlans(),
      owned: this.last && isSame(owned, this.last.owned) ? this.last.owned : owned,
      gear: cleanGear(Object.fromEntries(this.gear.entries())),
    };
    this.last = this.known;
    return this.known;
  }
  private readPlans(): SavedPlan[] {
    const order = this.about.get('order');
    const plans = inOrder(
      Object.fromEntries(
        Object.entries(this.raw).flatMap(([id, raw]) => (isUsablePlan(raw) ? [[id, cleanPlan(id, raw)]] : [])),
      ),
      Array.isArray(order) ? order.filter((id) => typeof id === 'string') : [],
    );
    // What stays the same stays the same object, which saves working it out again.
    return this.last ? mergePlanLists(this.last.plans, plans, this.last.plans) : plans;
  }

  /**
   * Two changes can leave something that makes no sense together, such as a node of a plan that was taken off the map.
   * Reading skips it, but it would come back once the plan has a place again.
   */
  private clearHidden(plan: SavedPlan) {
    const record = this.plans.get(plan.id);
    if (!record) return;
    const fields = toFields(plan);
    [...record.keys()].filter((key) => !fields.has(key)).forEach((key) => record.delete(key));
    // One from before there were drafts. Without this, the next change would be kept right away.
    if (plan.kept && !record.get('kept')) record.set('kept', plan.kept);
  }

  /** Writes down what differs from what was read last, and nothing else. */
  write(next: GroupContent) {
    const now = this.read();
    const changes = planChanges(now.plans, next.plans);
    const isNew = !this.hasContent;
    const others = [
      ...(isSame(now.owned, next.owned) ? [] : ['recipes']),
      ...(isSame(now.gear, next.gear) ? [] : ['gear']),
    ];
    const describe = () => {
      if (isNew) return [forAll('added', [])];
      if (this.returnsTo !== null) return [describeReturn(this.returnsTo)];
      return describeChanges(changes, now.plans, next.plans, others);
    };
    this.doc.transact(() => {
      const order = orderOf(next.plans);
      if (isNew || !isSame(order, orderOf(now.plans))) this.about.set('order', order);
      changes.forEach((change, id) => apply(this.plans, id, change));
      next.plans.filter(({ id }) => changes.has(id)).forEach((plan) => this.clearHidden(plan));
      writeValues(this.owned, now.owned, next.owned);
      writeValues(this.gear, { ...now.gear }, { ...next.gear });
      this.log.add(describe(), this.me());
    }, LOCAL);
    this.last = this.known = next;
  }
}

const recordOf = (fields: Fields): YRecord => new Y.Map([...fields]);

function apply(plans: Y.Map<YRecord>, id: string, change: RecordChange) {
  if (change.is === 'removed') plans.delete(id);
  else if (change.is === 'added') plans.set(id, recordOf(change.fields));
  else {
    const record = plans.get(id);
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
