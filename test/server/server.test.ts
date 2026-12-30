// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { backUp } from '../../server/backups';
import { readConfig } from '../../server/config';
import { createServer } from '../../server/createServer';
import { SECURITY_HEADERS } from '../../server/site';
import { GroupDatabase } from '../../server/GroupDatabase';
import type { NewGroup } from '../../src/sync/protocol';

const PASSWORD = 'correct horse';
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-'));
});
afterEach(() => rmSync(dir, { recursive: true }));

describe('settings', () => {
  test('it does not start without a password, or with a short one', () => {
    expect(() => readConfig({}, '/app')).toThrow('SHARE_PASSWORD');
    expect(() => readConfig({ SHARE_PASSWORD: 'short' }, '/app')).toThrow('SHARE_PASSWORD');
    expect(() => readConfig({ SHARE_PASSWORD: PASSWORD, PORT: 'x' }, '/app')).toThrow('PORT');
  });
  test('everything else has a place already', () => {
    expect(readConfig({ SHARE_PASSWORD: PASSWORD }, '/app')).toEqual({
      port: 8080,
      sharePassword: PASSWORD,
      dataDir: '/app/data',
      siteDir: '/app/site',
    });
  });
});

describe('answers', () => {
  let server: ReturnType<typeof createServer>;
  let home: string;
  beforeEach(async () => {
    const siteDir = join(dir, 'site');
    mkdirSync(join(siteDir, 'assets'), { recursive: true });
    writeFileSync(join(siteDir, 'index.html'), '<title>App</title>');
    writeFileSync(join(siteDir, 'assets', 'index-abc.js'), '1');
    writeFileSync(join(siteDir, 'assets', 'index-abc.js.gz'), gzipSync('1'));
    server = createServer({ port: 0, dataDir: join(dir, 'data'), siteDir, sharePassword: PASSWORD });
    home = `http://localhost:${await server.listen()}/`;
  });
  afterEach(() => server.close());

  test('odd requests to connect that are broken off do not stop it', async () => {
    const crashes: Error[] = [];
    const note = (error: Error) => crashes.push(error);
    process.on('uncaughtException', note);
    const { port, hostname } = new URL(home);
    for (let i = 0; i < 40; i++)
      await new Promise<void>((resolve) => {
        const socket = connect(Number(port), hostname, () => {
          socket.write(
            'GET / HTTP/1.1\r\nHost: [\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
              'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n',
          );
          setImmediate(() => socket.resetAndDestroy());
        });
        socket.on('error', () => {});
        socket.on('close', () => setTimeout(resolve, 3));
      });
    expect((await fetch(home + 'api/health')).ok).toBe(true);
    process.off('uncaughtException', note);
    expect(crashes).toEqual([]);
  });

  const post = (path: string, body: string, owner = '') =>
    fetch(home + path, { method: 'POST', body, headers: owner ? { Authorization: `Bearer ${owner}` } : {} });
  const create = async () =>
    (await (await post('api/groups', JSON.stringify({ password: PASSWORD }))).json()) as NewGroup;

  test('the app comes with strict rules, and only files with a hash in their name are kept', async () => {
    const page = await fetch(home);
    expect(await page.text()).toBe('<title>App</title>');
    expect(page.headers.get('cache-control')).toBe('no-cache');
    expect(page.headers.get('content-security-policy')).toContain("connect-src 'self'");
    const script = await fetch(`${home}assets/index-abc.js`);
    expect(script.headers.get('cache-control')).toContain('immutable');
    expect((await fetch(`${home}..%2fdata%2fgroups.db`)).status).toBe(404);
    expect((await fetch(`${home}nothing`)).status).toBe(404);
  });
  test('the rules are those of the app without a server, and one more', () => {
    const file = readFileSync('public/_headers', 'utf8');
    const nginx = readFileSync('docker/nginx.conf', 'utf8');
    Object.entries(SECURITY_HEADERS).forEach(([name, value]) => {
      const plain = value.replace("connect-src 'self'; ", '');
      expect(file).toContain(`${name}: ${plain}`);
      expect(nginx).toContain(`add_header ${name} "${plain}" always;`);
    });
  });
  test('a part of a file that makes no sense gets the whole file', async () => {
    const answer = await fetch(home, { headers: { Range: 'bytes=5-2' } });
    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe('<title>App</title>');
  });
  test.runIf(existsSync('/proc/self/fd'))('a download that is broken off leaves no file open', async () => {
    const file = join(dir, 'site', 'assets', 'large-abc.js');
    writeFileSync(file, 'x'.repeat(20_000_000));
    await server.close();
    server = createServer({ port: 0, dataDir: join(dir, 'data'), siteDir: join(dir, 'site'), sharePassword: PASSWORD });
    home = `http://localhost:${await server.listen()}/`;
    const openFiles = () =>
      readdirSync('/proc/self/fd').filter((fd) => {
        try {
          return readlinkSync(`/proc/self/fd/${fd}`) === file;
        } catch {
          return false;
        }
      });
    for (let i = 0; i < 5; i++) {
      const stop = new AbortController();
      await fetch(`${home}assets/large-abc.js`, { signal: stop.signal });
      stop.abort();
    }
    await vi.waitFor(() => expect(openFiles()).toEqual([]), { timeout: 3000 });
  });
  test('files are sent packed', async () => {
    const answer = await fetch(`${home}assets/index-abc.js`);
    expect(answer.headers.get('content-encoding')).toBe('gzip');
    expect(await answer.text()).toBe('1');
  });
  test('a file that has gone since the start does not stop it', async () => {
    rmSync(join(dir, 'site', 'index.html'));
    await expect(fetch(home)).rejects.toThrow();
    expect((await fetch(`${home}api/health`)).ok).toBe(true);
  });
  test('it says whether it is well', async () => {
    expect(await (await fetch(`${home}api/health`)).json()).toEqual({ ok: true });
  });
  test('a new group takes the password', async () => {
    expect((await post('api/groups', '{"password":"guess"}')).status).toBe(403);
    expect((await post('api/groups', 'nonsense')).status).toBe(400);
    expect((await post('api/groups', JSON.stringify({ password: 'x'.repeat(20_000) }))).status).toBe(413);
    const group = await create();
    expect(group.key).not.toBe(group.owner);
  });
  test('guessing the password gets a break', async () => {
    for (let i = 0; i < 10; i++) await post('api/groups', '{"password":"guess"}');
    expect((await post('api/groups', JSON.stringify({ password: PASSWORD }))).status).toBe(429);
  });
  test('only the owner can replace the key or delete a group', async () => {
    const { id, key, owner } = await create();
    expect((await post(`api/groups/${id}/key`, '', key)).status).toBe(403);
    expect((await fetch(`${home}api/groups/${id}`, { method: 'DELETE' })).status).toBe(403);
    const renewed = (await (await post(`api/groups/${id}/key`, '', owner)).json()) as { key: string };
    expect(renewed.key).not.toBe(key);
    const remove = () =>
      fetch(`${home}api/groups/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${owner}` } });
    expect((await remove()).status).toBe(200);
    expect((await remove()).status).toBe(403);
  });
});

describe('the database', () => {
  const day = (n: number) => new Date(Date.UTC(2026, 0, n, 12));

  test('keeps no key that someone could use', () => {
    const database = new GroupDatabase(dir);
    const { id, key, owner } = database.create();
    database.close();
    const raw = readdirSync(dir)
      .map((name) => readFileSync(join(dir, name), 'latin1'))
      .join('');
    expect(raw).toContain(id);
    expect(raw).not.toContain(key);
    expect(raw).not.toContain(owner);
  });

  test('a backup is a whole database, made once a day', async () => {
    const database = new GroupDatabase(dir);
    const { id, key } = database.create();
    database.store(id, new Uint8Array([1, 2, 3]));
    await backUp(database, dir, day(1));
    database.store(id, new Uint8Array([4]));
    await backUp(database, dir, day(1));
    database.close();

    const restored = join(dir, 'restored');
    mkdirSync(restored);
    writeFileSync(join(restored, 'groups.db'), readFileSync(join(dir, 'backups', 'groups-2026-01-01.db')));
    const old = new GroupDatabase(restored);
    expect(old.isMember(id, key)).toBe(true);
    expect([...old.load(id)!]).toEqual([1, 2, 3]);
    old.close();
  });
  test('only the last 30 backups stay', async () => {
    const database = new GroupDatabase(dir);
    for (let n = 1; n <= 32; n++) await backUp(database, dir, day(n));
    database.close();
    const copies = readdirSync(join(dir, 'backups')).sort();
    expect(copies).toHaveLength(30);
    expect(copies[0]).toBe('groups-2026-01-03.db');
  });
  test('data of a newer version is left alone', () => {
    const newer = new DatabaseSync(join(dir, 'groups.db'));
    newer.exec('PRAGMA user_version = 99');
    newer.close();
    expect(() => new GroupDatabase(dir)).toThrow('newer version');
  });
});
