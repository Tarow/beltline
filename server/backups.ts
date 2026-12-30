import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { GroupDatabase } from './GroupDatabase';

const KEPT = 30;
const HOUR = 3_600_000;
const NAME = /^groups-\d{4}-\d{2}-\d{2}\.db$/;

/** Copies the database once a day, and lets the oldest copies go. */
export async function backUp(database: GroupDatabase, dataDir: string, now = new Date()) {
  const dir = join(dataDir, 'backups');
  const file = join(dir, `groups-${now.toISOString().slice(0, 10)}.db`);
  if (existsSync(file)) return;
  mkdirSync(dir, { recursive: true });
  // Under its own name only once it is complete.
  await database.backUpTo(`${file}.part`);
  renameSync(`${file}.part`, file);
  const copies = readdirSync(dir).filter((name) => NAME.test(name));
  copies
    .sort()
    .slice(0, -KEPT)
    .forEach((name) => rmSync(join(dir, name)));
}

/** Looks every hour whether today's copy is there. Returns how to stop, which waits for a copy that is being made. */
export function keepBackups(database: GroupDatabase, dataDir: string) {
  let running = Promise.resolve();
  const run = () => {
    running = backUp(database, dataDir).catch((error: unknown) => console.error('The daily backup failed:', error));
  };
  run();
  const timer = setInterval(run, HOUR);
  return () => {
    clearInterval(timer);
    return running;
  };
}
