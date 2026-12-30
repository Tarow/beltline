import type * as Y from 'yjs';
import { addToLog, type LogEntry, type LoggedChange } from '../store/log';
import type { Me } from './GroupList';

const SHOWN_MS = 30 * 24 * 60 * 60_000;
/** Far more than friends do in a month, and still quick to send. */
const MAX_ENTRIES = 2000;

const isText = (v: unknown): v is string => typeof v === 'string';
const isEntry = (e: Partial<LogEntry> | null): e is LogEntry =>
  Number.isFinite(e?.at) &&
  [e?.by, e?.who, e?.id, e?.is, e?.name, e?.what].every(isText) &&
  Array.isArray(e?.fields) &&
  e.fields.every(isText);

/** The history of a group. It is part of the document, so it also has what someone did without a connection. */
export class GroupLog {
  constructor(private readonly list: Y.Array<LogEntry>) {}

  /** What happened in the last 30 days, the oldest first. */
  read(now = Date.now()): LogEntry[] {
    const entries = this.list
      .toArray()
      .filter(isEntry)
      // The clock of a computer can be wrong.
      .map((e) => (e.at > now ? { ...e, at: now } : e))
      .filter((e) => e.at > now - SHOWN_MS)
      // What was done without a connection arrives later than it happened.
      .sort((a, b) => a.at - b.at);
    // Two tabs, or a line that was replaced twice, can have left more lines than one piece of work needs.
    const log: LogEntry[] = [];
    entries.forEach((entry) => {
      const added = addToLog(log, entry);
      if (!added) return;
      if (added.replaces !== null) log.splice(added.replaces, 1);
      log.push(added.entry);
    });
    return log;
  }

  /** Call this in the same transaction as the change itself. */
  add(changes: LoggedChange[], { id, name }: Pick<Me, 'id' | 'name'>, now = Date.now()) {
    changes.forEach((change) => {
      const log = this.list.toArray().map((e) => (isEntry(e) ? e : null));
      const added = addToLog(log, { ...change, at: now, by: name, who: id });
      if (!added) return;
      if (added.replaces !== null) this.list.delete(added.replaces);
      this.list.push([added.entry]);
    });
    // Not by age, because one wrong clock would delete everything for everyone.
    if (this.list.length > MAX_ENTRIES) this.list.delete(0, this.list.length - MAX_ENTRIES);
  }
}
