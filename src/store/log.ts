import { automaticName, isPlaced, isStoredDraft, type SavedPlan } from '../plan/content';
import { SEPARATOR, type RecordChange } from './fields';

/** Takes the place of a plan's id for what belongs to none. */
export const ALL = 'all';

/** One line in the history of a group: who did what to which plan. */
export interface LogEntry {
  at: number;
  /** The name of whoever did it. */
  by: string;
  /** Tells people apart who have the same name. */
  who: string;
  /** The plan, or `ALL` for what belongs to none. */
  id: string;
  /** What the plan was called then. */
  name: string;
  what: 'added' | 'changed' | 'removed' | 'restored' | 'kept' | 'discarded';
  /** What of it was changed, in the order of the alphabet. */
  fields: string[];
}
export type LoggedChange = Omit<LogEntry, 'at' | 'by' | 'who'>;

/** Changes to the same plan within this time are one line. */
const SAME_WORK_MS = 10 * 60_000;
/** A line that is newer than this isn't written again only for its time. */
const FRESH_MS = 60_000;
/** Work goes on where it was, even if a few other lines came in between. */
const LOOK_BACK = 20;

/** What the history calls the parts of a plan. Everything else is about how something is made. Null isn't worth a line. */
const PARTS: Record<string, string | null> = {
  name: 'name',
  have: 'have',
  goals: 'goals',
  miner: 'miner',
  minerSpeed: 'miner',
  pace: 'speed',
  speed: 'speed',
  site: 'at',
  isTrial: 'at',
  autoNodes: 'at',
  nodes: 'at',
  built: 'built',
  bring: 'links',
  partly: 'links',
  pos: null,
  kept: null,
};

export const nameOf = ({ name, goals }: Pick<SavedPlan, 'name' | 'goals'>) => name || automaticName(goals);
/** For what belongs to no plan. */
export const forAll = (what: LogEntry['what'], fields: string[]): LoggedChange => ({
  id: ALL,
  name: '',
  what,
  fields,
});

/** For plans that were made what they were at some time. */
export const describeReturn = (at: number) => forAll('restored', [String(at)]);
/** The time that the plans were brought back to, or null for any other line. */
export const returnedTo = ({ id, what, fields }: LogEntry) =>
  id === ALL && what === 'restored' && Number(fields[0]) > 0 ? Number(fields[0]) : null;

/** Whether a change kept the draft of a factory, or took it back. */
function settledDraft(before: SavedPlan | undefined, after: SavedPlan, keys: string[]): 'kept' | 'discarded' | null {
  if (!before || !isPlaced(before) || !isPlaced(after) || isStoredDraft(after)) return null;
  if (keys.includes('kept')) return 'kept';
  return isStoredDraft(before) ? 'discarded' : null;
}

/** What a change is about, for the history. */
export function describeChanges(
  changes: Map<string, RecordChange>,
  before: SavedPlan[],
  after: SavedPlan[],
  others: string[],
): LoggedChange[] {
  const entries = [...changes].flatMap(([id, change]): LoggedChange[] => {
    const plan = [...after, ...before].find((p) => p.id === id);
    if (!plan) return [];
    const keys = change.is === 'changed' ? [...change.set.keys(), ...change.gone] : [];
    const parts = keys.flatMap((key) => {
      const [name] = key.split(SEPARATOR);
      return name in PARTS ? (PARTS[name] ?? []) : 'plan';
    });
    const draft =
      change.is === 'changed' &&
      settledDraft(
        before.find((p) => p.id === id),
        plan,
        keys,
      );
    if (draft) return [{ id, name: nameOf(plan), what: draft, fields: [] }];
    if (change.is === 'changed' && !parts.length) return [];
    return [{ id, name: nameOf(plan), what: change.is, fields: [...new Set(parts)].sort() }];
  });
  return others.length ? [...entries, forAll('changed', others)] : entries;
}

/**
 * Where a change belongs in the history: on a line of its own, or together with what the same person did there just now.
 *
 * @param log lines that can't be read are null
 * @returns the place of the line that it replaces, and what to write. Null if the history already says it.
 */
export function addToLog(
  log: (LogEntry | null)[],
  entry: LogEntry,
): { replaces: number | null; entry: LogEntry } | null {
  const age = (e: LogEntry) => entry.at - e.at;
  const from = Math.max(0, log.length - LOOK_BACK);
  const place = log.findLastIndex((e, i) => i >= from && e?.id === entry.id);
  const before = place < 0 ? null : log[place];
  if (before?.what === 'removed' && entry.what === 'added') entry = { ...entry, what: 'restored' };
  // What was added or brought back is still being set up. That says it all.
  const isStart = before?.what === 'added' || before?.what === 'restored';
  const isSameWork =
    before?.who === entry.who &&
    entry.what === 'changed' &&
    (before.what === 'changed' || (isStart && before.id !== ALL)) &&
    age(before) >= 0 &&
    age(before) < SAME_WORK_MS;
  if (!isSameWork) return { replaces: null, entry };
  const fields = isStart ? [] : [...new Set([...before.fields, ...entry.fields])].sort();
  const isKnown = before.name === entry.name && fields.length === before.fields.length;
  if (isKnown && age(before) < FRESH_MS) return null;
  return { replaces: place, entry: { ...entry, what: before.what, fields } };
}
