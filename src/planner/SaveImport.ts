import { countOf } from '../core/format';
import type { Game } from '../game/types';
import { readGame } from '../save/readGame';
import type { SavedGame } from '../save/types';
import type { WorkerAnswer } from '../save/worker';
import { cleanGear } from '../store/Store';
import type { Unlocked } from '../types';
import type { Planner } from './Planner';

const MAX_SAVE_BYTES = 500e6;
type Reader = (file: Blob) => Promise<SavedGame>;

/** Reads a save in a worker, so that the page keeps responding. Nothing of it is sent anywhere. */
const readInWorker: Reader = async (file) => {
  const content = await file.arrayBuffer();
  const worker = new Worker(new URL('../save/worker.ts', import.meta.url), { type: 'module' });
  try {
    const answer = await new Promise<WorkerAnswer>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<WorkerAnswer>) => resolve(e.data);
      worker.onerror = (e) => reject(new Error(e.message));
      worker.postMessage(content, [content]);
    });
    if ('error' in answer) throw new Error(answer.error);
    return answer.game;
  } finally {
    worker.terminate();
  }
};

/** The save behind all plans: uploading one, putting a newer one in its place, and taking it away. */
export class SaveImport {
  /** The file being read. An older one that is finished later is dropped. */
  private reading: symbol | null = null;

  constructor(
    private readonly planner: Planner,
    public read: Reader = readInWorker,
  ) {}

  ask() {
    this.planner.flush();
    this.planner.openDialog('import');
  }

  async open(file: File) {
    const { planner } = this;
    const reading = (this.reading = Symbol('save'));
    if (planner.state.dialog !== 'import') planner.openDialog('import');
    const fail = (error: string) => {
      if (this.reading !== reading) return;
      planner.setState({ importing: { is: 'failed', error } });
      planner.focus.rescue();
    };
    if (!/\.sav$/i.test(file.name)) {
      fail("That isn't a save. The file you need ends in .sav.");
      return;
    }
    if (file.size > MAX_SAVE_BYTES) {
      fail('That file is too large to be read here.');
      return;
    }
    planner.setState({ importing: { is: 'reading' } });
    try {
      const saved = await this.read(file);
      if (this.reading !== reading) return;
      if (!saved.buildings.length) {
        fail('There are no machines in this save yet.');
        return;
      }
      const game = readGame(saved, planner.store.load().game);
      this.take(game, saved, fail);
    } catch {
      fail(
        "This save couldn't be read. The file may be damaged, or from a version of the game that isn't known here yet. Nothing was changed.",
      );
    }
  }

  private take(game: Game, { unlocked: recipes, best }: SavedGame, fail: (error: string) => void) {
    const { planner } = this;
    const { failing } = planner.store;
    const unlocked: Unlocked = Object.fromEntries(recipes.map((name) => [name, 1]));
    const known = Object.fromEntries(Object.entries(best).filter(([, tier]) => tier));
    const gear = cleanGear({ ...planner.state.gear, ...known });
    const undo = planner.setGame(game, { ...planner.state.owned, ...unlocked }, gear);
    if (planner.store.failing && !failing) {
      undo();
      fail("What is in this save doesn't fit into this browser. Nothing was changed.");
      return;
    }
    this.reading = null;
    planner.close();
    if (planner.isOnMap) planner.map.showWorld();
    planner.say(
      `${countOf(game.factories.length, 'factory')} from your save ${game.factories.length === 1 ? 'is' : 'are'} on the map.`,
      {
        label: 'Undo',
        run: undo,
      },
    );
  }

  remove() {
    const { planner } = this;
    const undo = planner.setGame(null);
    planner.say('Your save is no longer on the map.', { label: 'Undo', run: undo });
    planner.focus.rescue('.page-name');
  }

  /** The window closes, so what is still being read no longer matters. */
  stop() {
    this.reading = null;
  }
}
