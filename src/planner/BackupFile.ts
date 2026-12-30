/** The parts of the File System Access API that are used here. Only Chrome and Edge have it. */
interface FileHandle {
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<{ write: (text: string) => Promise<void>; close: () => Promise<void> }>;
  queryPermission: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission: (options: { mode: 'readwrite' }) => Promise<PermissionState>;
}
type Picker = (options: { suggestedName: string; types: unknown[] }) => Promise<FileHandle>;

interface KnownFile {
  handle: FileHandle;
  /** It may hold what was lost here, so it is only written again once that is back, also after loading the page again. */
  isHeld: boolean;
}
/** Remembers the file, whose handle is the one thing local storage can't hold. */
export interface HandleStore {
  get: () => Promise<KnownFile | undefined>;
  set: (file: KnownFile | null) => Promise<void>;
}

/**
 * Off, or a file that is written with every change. After a restart, the browser may want a click first.
 * It is held when nothing was found in the browser, because then the file may be all that is left. If it can't be read
 * either, it is left alone.
 */
export type BackupState = { is: 'off' } | { is: 'on' | 'waiting' | 'failed' | 'held' | 'unreadable'; name: string };

const WRITE_DELAY_MS = 2000;
const picker = () => (window as { showSaveFilePicker?: Picker }).showSaveFilePicker;

/** A file on the player's disk that follows every change, as a copy outside the browser. */
export class BackupFile {
  state: BackupState = { is: 'off' };
  private handle: FileHandle | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    /** What to write, asked for at the last moment. Null leaves the file as it is. */
    private readonly text: (readFile: () => Promise<string>) => string | null | Promise<string | null>,
    private readonly onChange: () => void,
    /** Whether what is here is worth more than what is in the file. */
    private readonly isSound: boolean,
    /** Puts back what the file holds. False if it can't be read, and null if this isn't possible right now. */
    private readonly restore: (file: File) => Promise<boolean | null>,
    private readonly handles: HandleStore = databaseHandles(),
  ) {}

  /** Not inside another page either, where the browser refuses it. */
  static get isPossible() {
    return !!picker() && window.top === window.self;
  }

  /** Goes on with the file from last time, if the browser still allows it. */
  async resume() {
    if (!BackupFile.isPossible) return;
    try {
      const known = await this.handles.get();
      if (!known || this.handle) return;
      const { handle } = known;
      this.handle = handle;
      if (known.isHeld || !this.isSound) {
        this.set('held');
        if (!known.isHeld) await this.handles.set({ handle, isHeld: true });
        return;
      }
      const isAllowed = (await handle.queryPermission({ mode: 'readwrite' })) === 'granted';
      this.set(isAllowed ? 'on' : 'waiting');
      if (isAllowed) this.update();
    } catch {
      /* No database, such as in a private window. It can be chosen again. */
    }
  }

  /** Asks for a file, or for leave to go on with the one from last time. Only works right after a click. */
  async start() {
    if (this.state.is === 'held') {
      await this.bringBack();
      return;
    }
    const known = this.state.is === 'waiting' ? this.handle : null;
    try {
      if (known) {
        if ((await known.requestPermission({ mode: 'readwrite' })) !== 'granted') return;
      } else {
        const types = [{ description: 'Beltline', accept: { 'application/json': ['.json'] } }];
        this.handle = await picker()!({ suggestedName: 'beltline.json', types });
      }
    } catch {
      // Closed without choosing one.
      return;
    }
    await this.write();
    if (!known) await this.remember();
  }
  /** Only after this is the file written again. */
  private async bringBack() {
    const handle = this.handle!;
    const read = async () => {
      if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') return null;
      return this.restore(await handle.getFile());
    };
    const isBack = await read().catch(() => false);
    if (isBack === null || this.handle !== handle) return;
    this.set(isBack ? 'on' : 'unreadable');
    if (!isBack) return;
    await this.remember();
    this.update();
  }
  private remember = () => this.handles.set(this.handle && { handle: this.handle, isHeld: false }).catch(() => {});
  stop() {
    clearTimeout(this.timer);
    this.handle = null;
    void this.handles.set(null).catch(() => {});
    this.state = { is: 'off' };
    this.onChange();
  }

  /** After something was saved. */
  update() {
    if (!this.handle || ['waiting', 'held', 'unreadable'].includes(this.state.is)) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.write(), WRITE_DELAY_MS);
  }

  /** What is wrong with the file, and the click that solves it. Null if nothing is. */
  get trouble() {
    const { state } = this;
    if (state.is === 'off' || state.is === 'on') return null;
    const [text, label] = {
      waiting: [`The browser wants a click before it goes on with ${state.name}.`, 'Continue'],
      failed: [`${state.name} couldn't be written. Was it moved or opened elsewhere?`, 'Choose a file'],
      held: [`What was saved in this browser is gone, but ${state.name} may have it.`, 'Restore it'],
      unreadable: [`${state.name} couldn't be read, so it is left as it is.`, 'Choose another file'],
    }[state.is];
    return { text, label, run: () => void this.start() };
  }

  private async write() {
    const { handle } = this;
    if (!handle) return;
    try {
      const text = await this.text(async () => (await handle.getFile()).text());
      if (text !== null) {
        const file = await handle.createWritable();
        await file.write(text);
        await file.close();
      }
      if (this.handle === handle) this.set('on');
    } catch {
      if (this.handle === handle) this.set('failed');
    }
  }
  private set(is: Exclude<BackupState['is'], 'off'>) {
    if (this.state.is === is) return;
    this.state = { is, name: this.handle!.name };
    this.onChange();
  }
}

const DATABASE = 'beltline';
const TABLE = 'handles';
const KEY = 'backup';

function databaseHandles(): HandleStore {
  const run = (mode: IDBTransactionMode, act: (table: IDBObjectStore) => IDBRequest) =>
    new Promise<unknown>((resolve, reject) => {
      const opening = indexedDB.open(DATABASE, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(TABLE);
      opening.onerror = () => reject(new Error('No database'));
      opening.onsuccess = () => {
        const database = opening.result;
        try {
          const request = act(database.transaction(TABLE, mode).objectStore(TABLE));
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(new Error('Not stored'));
          request.transaction!.oncomplete = () => database.close();
        } catch {
          database.close();
          reject(new Error('Not stored'));
        }
      };
    });
  return {
    get: () => run('readonly', (table) => table.get(KEY)) as Promise<KnownFile | undefined>,
    set: async (file) => {
      await run('readwrite', (table) => (file ? table.put(file, KEY) : table.delete(KEY)));
    },
  };
}
