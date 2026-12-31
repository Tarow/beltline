import { HocuspocusProvider } from '@hocuspocus/provider';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';
import { SharingError, type Connection } from '../planner/sharing';
import { FULL, OUTDATED, REFUSED, toToken } from './protocol';
import { People } from './People';
import { LOCAL, GroupDoc } from './GroupDoc';
import type { Me } from './GroupList';

const COPY_NAME = 'beltline-group-';
/** Longest wait for a server that doesn't answer, before someone is told. */
const PATIENCE_MS = 10_000;
/** The same for all plans that go out over a slow line. */
const SEND_PATIENCE_MS = 90_000;
/** A copy that takes longer than this is left alone, and the server has to do. */
const COPY_PATIENCE_MS = 5000;
/** How long changes can be on their way before it no longer counts as connected. */
const SLOW_MS = 4000;
/** Between two tries to get in, when the server can be reached but has a problem. */
export const RETRY_MS = 3000;
/** Longest pause between two tries to reach the server. */
const MAX_PAUSE_MS = 10_000;
/** Between two looks whether someone else has made room in a group that is full. */
export const FULL_PAUSE_MS = 60_000;

const REASONS: Partial<Record<Connection, string>> = {
  refused: 'This invite link no longer works. Ask your friends for a new one.',
  outdated: 'The app has been updated. Load this page again first.',
  full: 'These plans and the save with them are too large for this server.',
};

/** Whether the browser keeps databases. Some private windows don't. */
const canKeepCopy = () =>
  new Promise<boolean>((resolve) => {
    try {
      const request = indexedDB.open(`${COPY_NAME}test`);
      request.onsuccess = () => {
        request.result.close();
        resolve(true);
      };
      request.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });

/**
 * One group, connected with everyone else who has it open. A copy stays in this browser, so it opens at once and
 * also without the server.
 */
export class Room {
  readonly doc = new Y.Doc();
  readonly plans: GroupDoc;
  readonly people: People;
  /** The key that it connected with last. It still counts after another tab has left the group. */
  usedKey: string;
  private state: Connection = 'connecting';
  /** Runs while changes are on their way. */
  private slowTimer: ReturnType<typeof setTimeout> | undefined;
  private isSlow = false;
  private fullTimer: ReturnType<typeof setTimeout> | undefined;
  /** Called when the connection changes. */
  onStatus = () => {};
  /** Called when others have changed something. */
  onRemoteChange = () => {};

  private copy: IndexeddbPersistence | null = null;
  private provider: HocuspocusProvider;
  private readonly waiting = new Set<() => void>();

  /** @param readKey is asked again for every connection, because the key can be replaced */
  constructor(
    readonly id: string,
    private readonly address: string,
    private readonly readKey: () => string | undefined,
    me: () => Me,
  ) {
    this.plans = new GroupDoc(this.doc, me);
    this.people = new People(me);
    this.usedKey = readKey() ?? '';
    this.doc.on('afterTransaction', ({ origin, changed }: Y.Transaction) => {
      if (origin !== LOCAL && changed.size) this.onRemoteChange();
      if (origin === LOCAL && this.state === FULL) this.tryLater(RETRY_MS);
    });
    this.provider = this.connect();
  }

  private connect() {
    const provider: HocuspocusProvider = new HocuspocusProvider({
      url: this.address,
      name: this.id,
      document: this.doc,
      token: () => {
        this.usedKey = this.readKey() ?? this.usedKey;
        return toToken(this.usedKey);
      },
      maxDelay: MAX_PAUSE_MS,
      onSynced: () => {
        this.people.sendAgain();
        this.become('online');
      },
      onUnsyncedChanges: ({ number }) => this.watchSending(number > 0),
      onStateless: () => this.people.sendAgain(),
      onClose: ({ event }) => {
        this.people.forget();
        if (this.isShutOut) return;
        if (event.reason === FULL) {
          this.become(FULL);
          provider.disconnect();
          this.tryLater(FULL_PAUSE_MS);
          return;
        }
        this.become('connecting');
        tryAgain();
      },
      onAuthenticationFailed: ({ reason }) => {
        if (reason !== REFUSED && reason !== OUTDATED) {
          tryAgain();
          return;
        }
        this.become(reason);
        provider.disconnect();
      },
    });
    /** For when the server is there but has a problem. As long as it isn't, the provider tries by itself. */
    const tryAgain = () =>
      setTimeout(() => {
        if (provider === this.provider && !this.isShutOut) void provider.authenticate();
      }, RETRY_MS);
    this.people.attach(provider.awareness);
    return provider;
  }

  /** Reads the copy in this browser, if there is one. The server is asked at the same time. */
  async loadCopy() {
    const load = async () => {
      if (!(await canKeepCopy())) return;
      const copy = new IndexeddbPersistence(COPY_NAME + this.id, this.doc);
      this.copy = copy;
      await copy.whenSynced;
      // Another tab deletes it, or the browser needs the space. Writing to it would throw from then on.
      const stop = () => void copy.destroy();
      copy.db?.addEventListener('versionchange', stop);
      copy.db?.addEventListener('close', stop);
    };
    await Promise.race([load(), new Promise((resolve) => setTimeout(resolve, COPY_PATIENCE_MS))]);
  }

  get connection(): Connection {
    return this.state === 'online' && this.isSlow ? 'connecting' : this.state;
  }
  /** A dead line takes a while to be noticed. Changes that nobody confirms show it earlier. */
  private watchSending(isSending: boolean) {
    if (isSending) {
      this.slowTimer ??= setTimeout(() => {
        this.isSlow = true;
        this.notify();
      }, SLOW_MS);
      return;
    }
    clearTimeout(this.slowTimer);
    this.slowTimer = undefined;
    this.isSlow = false;
    this.notify();
  }

  /** The server has turned this browser away. Only a full group is tried again, after a while. */
  get isShutOut() {
    return this.state === 'refused' || this.state === 'outdated' || this.state === 'full';
  }
  get isWaiting() {
    return this.state !== 'online' || this.provider.hasUnsyncedChanges;
  }

  /** There may be room by then. */
  private tryLater(pause: number) {
    clearTimeout(this.fullTimer);
    this.fullTimer = setTimeout(() => this.reconnect(), pause);
  }

  /** Starts over, with the key as it is now. */
  reconnect() {
    clearTimeout(this.fullTimer);
    this.provider.destroy();
    this.provider = this.connect();
    this.become('connecting');
  }

  private become(connection: Connection) {
    this.state = connection;
    this.notify();
  }
  private notify() {
    this.onStatus();
    [...this.waiting].forEach((check) => check());
  }

  /** Throws if it takes too long, or if the server doesn't let this browser in. */
  private until(isDone: () => boolean, patience = PATIENCE_MS) {
    return new Promise<void>((resolve, reject) => {
      const finish = (error?: SharingError) => {
        clearTimeout(timer);
        this.waiting.delete(check);
        if (error) reject(error);
        else resolve();
      };
      const check = () => {
        if (isDone()) finish();
        else if (this.isShutOut) finish(new SharingError(REASONS[this.connection]));
      };
      const timer = setTimeout(
        () => finish(new SharingError("The server didn't answer. Check your connection and try again.")),
        patience,
      );
      this.waiting.add(check);
      check();
    });
  }
  untilOnline = () => this.until(() => this.state === 'online');
  untilSent = () => this.until(() => !this.isWaiting, SEND_PATIENCE_MS);
  /** Until there are plans to show, from the copy or from the server. */
  async untilFilled() {
    if (this.plans.hasContent) return;
    await this.untilOnline();
    if (!this.plans.hasContent) throw new SharingError('No plans have arrived there yet. Try again in a minute.');
  }

  /** @param forget also deletes the copy in this browser */
  close(forget = false) {
    this.onStatus = this.onRemoteChange = () => {};
    clearTimeout(this.slowTimer);
    clearTimeout(this.fullTimer);
    this.people.close();
    this.provider.destroy();
    if (forget) void this.copy?.clearData();
    else void this.copy?.destroy();
    this.doc.destroy();
  }
}
