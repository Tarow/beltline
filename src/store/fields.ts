import { isPlain, textOf, type Plain } from '../core/plain';

/**
 * Plans taken apart into single fields, such as one recipe or the place of one card. Two people can then change the
 * same plan at once, and only the same field of it goes to the last one.
 *
 * Each field is kept by its path. Objects have an entry of their own, so that empty ones come back as they were, and so
 * that a change to something inside an object that is gone is left out.
 */
export type Fields = Map<string, unknown>;

export const SEPARATOR = '\n';

/** Only makes sense as a whole: a place, a ticked step, or how a factory was kept. */
const isWhole = (path: string[], value: Plain) =>
  ('x' in value && 'y' in value) || path.at(-2) === 'built' || (path.length === 1 && path[0] === 'kept');

/** The lists whose entries are fields of their own, and what each entry goes by. The list itself keeps the order. */
const LISTS: Record<string, (entry: unknown) => string> = {
  goals: (goal) => (goal as { id: string }).id,
  nodes: String,
};
const isList = (key: string, value: unknown): value is unknown[] => Object.hasOwn(LISTS, key) && Array.isArray(value);
/** Whether the field only holds the ones below it. */
const isHolder = (key: string, value: unknown) =>
  Object.hasOwn(LISTS, key) ? Array.isArray(value) : isPlain(value) && !isWhole(key.split(SEPARATOR), value);

export function toFields(record: object): Fields {
  const fields: Fields = new Map();
  const add = (path: string[], value: unknown) => {
    if (value === undefined) return;
    const key = path.join(SEPARATOR);
    if (isList(key, value)) {
      fields.set(key, value.map(LISTS[key]));
      value.forEach((entry) => fields.set(key + SEPARATOR + LISTS[key](entry), entry));
    } else if (isPlain(value) && !isWhole(path, value)) {
      fields.set(key, {});
      Object.entries(value).forEach(([name, v]) => add([...path, name], v));
    } else fields.set(key, value);
  };
  Object.entries(record).forEach(([name, value]) => add([name], value));
  return fields;
}

/** Puts a record together again. Fields of something that is gone are skipped. */
export function fromFields(fields: Fields): Plain {
  const record: Plain = {};
  const put = (target: Plain, name: string, value: unknown) =>
    // Unlike an assignment, this is harmless for every name.
    Object.defineProperty(target, name, { value, enumerable: true, configurable: true, writable: true });
  const objects = new Map<string, Plain>([['', record]]);
  const depth = (key: string) => key.split(SEPARATOR).length;
  [...fields]
    .map(([key, value]) => ({ key, value, depth: depth(key) }))
    .sort((a, b) => a.depth - b.depth)
    .forEach(({ key, value }) => {
      const at = key.lastIndexOf(SEPARATOR);
      const parent = at < 0 ? '' : key.slice(0, at);
      const target = objects.get(parent);
      if (!target) return;
      const name = key.slice(at + 1);
      if (isList(key, value)) put(target, name, entriesIn(fields, key, value as string[]));
      else if (isHolder(key, value)) {
        const own: Plain = {};
        objects.set(key, own);
        put(target, name, own);
      } else put(target, name, value);
    });
  return record;
}
/** Someone else may have added an entry that the order doesn't know. Those come last. */
function entriesIn(fields: Fields, list: string, order: string[]) {
  const start = list + SEPARATOR;
  const known = [...fields.keys()].filter((key) => key.startsWith(start)).map((key) => key.slice(start.length));
  return [...new Set([...order, ...known])].flatMap((id) => fields.get(start + id) ?? []);
}

export const isSame = (a: unknown, b: unknown) => a === b || textOf(a) === textOf(b);

/** What happened to one record. */
export type RecordChange =
  { is: 'added'; fields: Fields } | { is: 'removed' } | { is: 'changed'; set: Fields; gone: string[] };
export type Records = Record<string, object>;

function changeOf(before: object, after: object): RecordChange | null {
  const [a, b] = [toFields(before), toFields(after)];
  const set: Fields = new Map([...b].filter(([key, value]) => !a.has(key) || !isSame(a.get(key), value)));
  const gone = [...a.keys()].filter((key) => !b.has(key));
  return set.size || gone.length ? { is: 'changed', set, gone } : null;
}

/** Every record that differs between two sets of them. */
export function changesBetween(before: Records, after: Records): Map<string, RecordChange> {
  const changes = new Map<string, RecordChange>();
  if (before === after) return changes;
  Object.keys(before).forEach((id) => {
    if (!Object.hasOwn(after, id)) changes.set(id, { is: 'removed' });
  });
  Object.entries(after).forEach(([id, record]) => {
    if (!Object.hasOwn(before, id)) changes.set(id, { is: 'added', fields: toFields(record) });
    else if (before[id] !== record) {
      const change = changeOf(before[id], record);
      if (change) changes.set(id, change);
    }
  });
  return changes;
}

/** Anything that keeps fields by their key. */
export interface FieldStore {
  get: (key: string) => unknown;
  set: (key: string, value: unknown) => unknown;
  delete: (key: string) => unknown;
  keys: () => Iterable<string>;
}
export function patchFields(fields: FieldStore, { set, gone }: { set: Fields; gone: string[] }) {
  gone.forEach((key) => fields.delete(key));
  const isNew = [...set].filter(([key, value]) => isHolder(key, value) && !isHolder(key, fields.get(key)));
  // What someone else wrote into it while it was gone would come back with it.
  isNew.forEach(([holder]) =>
    [...fields.keys()]
      .filter((key) => key.startsWith(holder + SEPARATOR) && !set.has(key))
      .forEach((key) => fields.delete(key)),
  );
  set.forEach((value, key) => fields.set(key, value));
}

/** Repeats changes on another set of records. One that is gone there stays gone. */
export function applyChanges<T extends Records>(changes: Map<string, RecordChange>, onto: T): T {
  if (!changes.size) return onto;
  const result: Records = { ...onto };
  changes.forEach((change, id) => {
    if (change.is === 'removed') delete result[id];
    else if (!Object.hasOwn(result, id)) {
      if (change.is === 'added') result[id] = fromFields(change.fields);
    } else {
      const fields = toFields(result[id]);
      // Both made the same one. What only one of them wrote stays.
      patchFields(fields, change.is === 'added' ? { set: change.fields, gone: [] } : change);
      result[id] = fromFields(fields);
    }
  });
  return result as T;
}
