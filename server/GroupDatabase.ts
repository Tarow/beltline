import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { NewGroup } from '../src/sync/protocol';
import { hashOf, isSecret, newId, newSecret } from './secrets';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** One entry for every change to the tables, never edited once released. SQLite counts how many were made. */
const MIGRATIONS = [
  `CREATE TABLE groups (
     id TEXT PRIMARY KEY,
     key_hash BLOB NOT NULL,
     owner_hash BLOB NOT NULL,
     created INTEGER NOT NULL,
     saved INTEGER NOT NULL DEFAULT 0,
     data BLOB
   ) STRICT;
   CREATE TABLE versions (
     group_id TEXT NOT NULL,
     saved INTEGER NOT NULL,
     replaced INTEGER NOT NULL,
     data BLOB NOT NULL,
     PRIMARY KEY (group_id, saved)
   ) STRICT`,
];

/** What every group shares, in one file. */
export class GroupDatabase {
  private readonly db: DatabaseSync;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.db = new DatabaseSync(join(dataDir, 'groups.db'));
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000');
    this.migrate();
  }

  private migrate() {
    const { user_version: done } = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (done > MIGRATIONS.length) throw new Error('The data was written by a newer version of this server.');
    MIGRATIONS.slice(done).forEach((change, i) =>
      this.db.exec(`BEGIN; ${change}; PRAGMA user_version = ${done + i + 1}; COMMIT`),
    );
  }

  create(): NewGroup {
    const group = { id: newId(), key: newSecret(), owner: newSecret() };
    this.db
      .prepare('INSERT INTO groups (id, key_hash, owner_hash, created) VALUES (?, ?, ?, ?)')
      .run(group.id, hashOf(group.key), hashOf(group.owner), Date.now());
    return group;
  }
  /** Null if there is no such group, or it belongs to someone else. */
  renewKey(id: string, owner: string): string | null {
    if (!this.isOwner(id, owner)) return null;
    const key = newSecret();
    this.db.prepare('UPDATE groups SET key_hash = ? WHERE id = ?').run(hashOf(key), id);
    return key;
  }
  /** False for the same reasons. */
  remove(id: string, owner: string) {
    if (!this.isOwner(id, owner)) return false;
    this.db.prepare('DELETE FROM versions WHERE group_id = ?').run(id);
    this.db.prepare('DELETE FROM groups WHERE id = ?').run(id);
    return true;
  }

  isMember = (id: string, key: string) => this.matches('key_hash', id, key);
  isOwner = (id: string, owner: string) => this.matches('owner_hash', id, owner);
  private matches(column: 'key_hash' | 'owner_hash', id: string, secret: string) {
    const row = this.db.prepare(`SELECT ${column} AS hash FROM groups WHERE id = ?`).get(id);
    return !!row && isSecret(secret, row.hash as Uint8Array);
  }

  /** Null for a group that nobody has written to yet. */
  load(id: string) {
    const row = this.db.prepare('SELECT data FROM groups WHERE id = ?').get(id);
    return (row?.data ?? null) as Uint8Array | null;
  }
  /** Does nothing for a group that was deleted in the meantime. */
  store(id: string, data: Uint8Array, now = Date.now()) {
    const before = this.db.prepare('SELECT data, saved FROM groups WHERE id = ?').get(id);
    if (!before) return;
    // The first change in an hour keeps how it was before.
    if (before.data && Math.floor(now / HOUR) !== Math.floor((before.saved as number) / HOUR)) {
      this.db
        .prepare('INSERT OR IGNORE INTO versions (group_id, saved, replaced, data) VALUES (?, ?, ?, ?)')
        .run(id, before.saved, now, gzipSync(before.data as Uint8Array));
      this.forgetVersions(id, now);
    }
    this.db.prepare('UPDATE groups SET data = ?, saved = ? WHERE id = ?').run(data, now, id);
  }

  /**
   * Every hour with changes is kept for two days, and after that the last one of each day for a month.
   * What counts is when it was replaced, because until then it was how things were.
   */
  private forgetVersions(id: string, now: number) {
    this.db
      .prepare(
        `DELETE FROM versions WHERE group_id = :id AND (
           replaced < :month OR
           (replaced < :days AND saved NOT IN (SELECT max(saved) FROM versions WHERE group_id = :id GROUP BY saved / ${DAY}))
         )`,
      )
      .run({ id, month: now - 30 * DAY, days: now - 2 * DAY });
  }
  /** When the plans were as they were kept, the latest first. */
  versions(id: string) {
    const rows = this.db.prepare('SELECT saved FROM versions WHERE group_id = ? ORDER BY saved DESC').all(id);
    return rows.map((row) => row.saved as number);
  }
  version(id: string, saved: number) {
    const row = this.db.prepare('SELECT data FROM versions WHERE group_id = ? AND saved = ?').get(id, saved);
    return row ? gunzipSync(row.data as Uint8Array) : null;
  }

  /** Copies everything while people go on working. */
  backUpTo = (file: string) => backup(this.db, file);
  /** Throws if the file can't be read any more. */
  check() {
    this.db.prepare('SELECT count(*) FROM groups').get();
  }
  close() {
    this.db.close();
  }
}
