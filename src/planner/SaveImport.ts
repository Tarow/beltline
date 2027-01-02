import { findFactories, mergeFound, splitFound, type FoundFactory } from '../save/found';
import { toPlans } from '../save/toPlans';
import type { SavedGame } from '../save/types';
import type { WorkerAnswer } from '../save/worker';
import { automaticName, cleanName } from '../plan/content';
import { cleanGear } from '../store/gear';
import type { Unlocked } from '../types';
import type { Planner } from './Planner';
import { FoundMap } from './FoundMap';
import type { FoundView, SaveChoice } from './state';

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
  readonly map = new FoundMap((mapView) => this.look(mapView));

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
    planner.setState({
      importing: {
        is: 'read',
        game,
        found,
        plans: this.plansFor(game, found),
        picked: [],
        shown: '',
        names: {},
        mapView: 'all',
        undoSettings,
      },
    });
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
  /** Closes the details, where they are part of the list. */
  hide() {
    this.choose({ shown: '' });
  }
  /** Opens the details of one. Picked from the list, the map goes there too. */
  show(id: string, isFromMap = false) {
    this.choose({ shown: id, ...(isFromMap ? { mapView: this.map.frame?.view ?? null } : {}) });
    if (!isFromMap) this.map.showHome();
  }
  rename(id: string, name: string) {
    this.choose({ names: { ...this.choice.names, [id]: name } });
  }
  /** Puts two together. The first keeps its place in the list, and a name that was typed. */
  merge(id: string, other: string) {
    const { game, found, picked, names } = this.choice;
    const result = mergeFound(game, found, [id, other], this.planner.network.factories());
    const { merged } = result;
    const name = names[id] ?? names[other];
    this.regroup(result.found, {
      shown: merged.id,
      picked: [id, other].some((p) => picked.includes(p)) ? [...picked, merged.id] : picked,
      names: name === undefined ? names : { ...names, [merged.id]: name },
    });
    this.map.showHome();
  }
  /** Takes one apart. Its parts are picked if it was, and the map stays, so that both are in sight. */
  split(id: string, into: number[][]) {
    const { game, found, picked } = this.choice;
    const result = splitFound(game, found, id, into, this.planner.network.factories());
    const parts = result.filter((f) => !found.includes(f)).map((f) => f.id);
    this.regroup(result, {
      shown: parts[0],
      picked: picked.includes(id) ? [...picked, ...parts] : picked,
      mapView: this.map.frame?.view ?? null,
    });
  }
  private regroup(found: FoundFactory[], patch: Partial<SaveChoice>) {
    const isHere = (id: string) => found.some((f) => f.id === id);
    const picked = (patch.picked ?? this.choice.picked).filter(isHere);
    this.choose({ ...patch, found, plans: this.plansFor(this.choice.game, found), picked });
  }
  private look(mapView: FoundView) {
    if (this.planner.state.importing?.is === 'read') this.planner.setState({ importing: { ...this.choice, mapView } });
  }

  private plansFor(game: SavedGame, chosen: FoundFactory[]) {
    return toPlans(game, chosen, new Set(this.planner.network.factories().flatMap((f) => f.nodes)));
  }
  add() {
    const { game, found, picked, names } = this.choice;
    const chosen = found
      .filter((f) => picked.includes(f.id))
      .map((f) => ({ ...f, name: cleanName(names[f.id]?.trim()) || f.name }));
    const factories = this.plansFor(game, chosen).map(({ plan }) => ({
      ...plan,
      name: plan.name === automaticName(plan.goals) ? '' : plan.name,
    }));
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
