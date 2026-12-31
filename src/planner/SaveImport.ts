import { findFactories, mergeFound, splitFound } from '../save/found';
import { toPlans } from '../save/toPlans';
import type { SavedGame } from '../save/types';
import type { WorkerAnswer } from '../save/worker';
import { automaticName, cleanName } from '../plan/content';
import { cleanGear } from '../store/Store';
import type { Unlocked } from '../types';
import type { Planner } from './Planner';
import type { SaveChoice } from './state';

const MAX_SAVE_BYTES = 500e6;
export const SETTINGS_TAKEN = 'Recipes, miner, belt and pipe imported.';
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

/** Taking over what a save of the game says. */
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
      this.take(saved);
    } catch {
      fail("Couldn't read this save. It may be damaged or from a newer game version. Nothing was changed.");
    }
  }

  /** The recipes and the gear are set right away. Which factories to take is asked. */
  private take(game: SavedGame) {
    const { planner } = this;
    const unlocked: Unlocked = Object.fromEntries(game.unlocked.map((name) => [name, 1]));
    const known = Object.fromEntries(Object.entries(game.best).filter(([, tier]) => tier));
    const gear = cleanGear({ ...planner.state.gear, ...known });
    const undoSettings = planner.takeSettings({ ...planner.state.owned, ...unlocked }, gear);
    this.reading = null;
    const found = findFactories(game, planner.network.factories());
    if (!found.length) {
      planner.close();
      planner.say(`${SETTINGS_TAKEN} There are no factories in it.`, { label: 'Undo', run: undoSettings });
      return;
    }
    planner.setState({ importing: { is: 'read', game, found, picked: [], plans: null, undoSettings } });
    planner.focus.rescue();
  }

  // ---- Picking what becomes a factory here

  private get choice(): SaveChoice {
    const { importing } = this.planner.state;
    if (importing?.is !== 'read') throw new Error('No save is open');
    return importing;
  }
  private choose(patch: Partial<SaveChoice>) {
    this.planner.setState({ importing: { ...this.choice, ...patch } });
    this.planner.focus.rescue();
  }

  undoSettings() {
    this.choice.undoSettings?.();
    this.choose({ undoSettings: null });
  }
  toggle(id: string) {
    const { picked } = this.choice;
    this.choose({ picked: picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id] });
  }
  /** What looks like a factory that is here already has to be picked by itself. */
  pickAll(isOn: boolean) {
    this.choose({ picked: isOn ? this.choice.found.filter((f) => !f.twin).map((f) => f.id) : [] });
  }
  merge() {
    const { game, found, picked } = this.choice;
    const result = mergeFound(game, found, picked, this.planner.network.factories());
    this.choose({ found: result.found, picked: [result.merged.id] });
  }
  split(id: string) {
    const { game, found, picked } = this.choice;
    this.choose({
      found: splitFound(game, found, id, this.planner.network.factories()),
      picked: picked.filter((p) => p !== id),
    });
  }
  review() {
    const { game, found, picked } = this.choice;
    const usedNodes = new Set(this.planner.network.factories().flatMap((f) => f.nodes));
    const chosen = found.filter((f) => picked.includes(f.id));
    this.choose({ plans: toPlans(game, chosen, usedNodes) });
  }
  backToPicking() {
    this.choose({ plans: null });
  }
  rename(id: string, name: string) {
    const { plans } = this.choice;
    this.choose({ plans: plans!.map((p) => (p.plan.id === id ? { ...p, plan: { ...p.plan, name } } : p)) });
  }
  add() {
    const factories = this.choice.plans!.map(({ plan }) => {
      const name = cleanName(plan.name.trim());
      return { ...plan, name: name === automaticName(plan.goals) ? '' : name };
    });
    this.planner.library.addFactories(factories);
  }

  /** What is still being read no longer matters. */
  stop() {
    this.reading = null;
  }
  /** The window closes. The recipes and the gear stay, so the way back does too. */
  leave() {
    this.stop();
    const { importing } = this.planner.state;
    if (importing?.is === 'read' && importing.undoSettings)
      this.planner.say(SETTINGS_TAKEN, { label: 'Undo', run: importing.undoSettings });
  }
}
